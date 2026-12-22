#!/usr/bin/env python3
"""Directory-descriptor backed implementation of the safe-paths rules.

safe-paths.sh used to walk a target as a pathname -- a chain of `[[ -L ]]`,
`[[ -d ]]` and `[[ -O ]]` tests -- and then hand the same pathname to
`cd -P`. Every one of those tests resolves the path again, so nothing tied
the directory that was checked to the directory that was written to: an
attacker able to write to any ancestor could swap a component in between and
`cd -P` would follow it. The ownership test was also `-O` alone, which says
who owns a directory but not who may write to it, so an owned but
group- or world-writable ancestor passed.

So the walk happens on file descriptors instead. Each component is opened
with O_NOFOLLOW | O_DIRECTORY relative to its parent's descriptor, which
refuses a symlink outright rather than resolving it, and is then checked
with fstat on that descriptor -- the object itself, not a name that may
since have been pointed elsewhere. Every later step (creating the temporary,
renaming it into place, unlinking) is made relative to the descriptor that
was checked, so no pathname is ever resolved a second time and there is no
window to swap anything into.

Usage, called from safe-paths.sh -- not a public interface:
    safe-paths.py dir  DIR
    safe-paths.py put  DIR NAME MODE [EXPECT]   (content on stdin)
    safe-paths.py drop DIR NAME [EXPECT]

EXPECT makes the write or the removal conditional on what is at NAME when it
happens: "absent" for nothing at all, or "sha256:<hex>" for a plain file with
exactly those bytes. When it does not hold, the file at NAME stays and the
exit status is 3, so a caller that checked a file earlier never replaces or
removes one that someone wrote since.

A sha256 expectation cannot be checked and acted on in one system call: a
check of NAME followed by a rename over it or an unlink of it leaves a window
in which an editor can save a new file there, which the rename or unlink
would then destroy. So the file is first renamed aside to a private name,
which takes it away from anyone writing NAME, and only the bytes moved aside
are checked. An editor saving meanwhile creates a new NAME, which the new
file is then linked beside and never over. Bytes that turn out changed go
back to NAME, or, when a newer file took NAME meanwhile, stay as NAME.kept-N.
What this cannot see is a program that opened the file before it moved and
writes into it after its bytes were checked.
"""

import errno
import hashlib
import os
import stat
import sys

# A directory anyone but the owner can write to is a directory anyone but the
# owner can swap entries in, so ownership alone is not enough to trust one.
FORBIDDEN_DIR_BITS = stat.S_IWGRP | stat.S_IWOTH


def fail(message):
    sys.stderr.write("safe-paths: %s\n" % message)
    raise SystemExit(1)


NOT_AS_EXPECTED = 3


def check_expect(expect):
    if expect is None or expect == "absent":
        return expect
    digest = expect[len("sha256:"):]
    if expect.startswith("sha256:") and len(digest) == 64 and all(c in "0123456789abcdef" for c in digest):
        return expect
    fail("bad expectation: %s" % expect)


def holds(dir_fd, name, expect):
    """Whether NAME in DIR is what EXPECT says, read through the descriptor."""
    if expect == "absent":
        try:
            os.lstat(name, dir_fd=dir_fd)
        except FileNotFoundError:
            return True
        return False
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dir_fd)
    except OSError:
        return False
    with os.fdopen(fd, "rb") as current:
        if not stat.S_ISREG(os.fstat(current.fileno()).st_mode):
            return False
        return "sha256:" + hashlib.sha256(current.read()).hexdigest() == expect


def displace(dir_fd, name, expect, shown):
    """Rename NAME aside and return the private name it now has, when the
    bytes moved are what EXPECT says. Otherwise put them back, or keep them
    as NAME.kept-N when a newer file took NAME meanwhile, and exit with
    NOT_AS_EXPECTED."""
    aside = ".%s.%s.aside" % (name, os.urandom(6).hex())
    try:
        os.rename(name, aside, src_dir_fd=dir_fd, dst_dir_fd=dir_fd)
    except FileNotFoundError:
        not_as_expected(shown, expect)
    try:
        same = holds(dir_fd, aside, expect)
    except OSError:
        same = False
    if same:
        return aside
    put_back(dir_fd, aside, name, shown)
    not_as_expected(shown, expect)


def put_back(dir_fd, aside, name, shown):
    """Give the file moved aside its name again, or NAME.kept-N when a newer
    file took NAME meanwhile; never over a file. When that fails, stop and
    say where it is, so it is never left behind unnamed."""
    kept = name
    for n in range(1, 1000):
        try:
            os.link(aside, kept, src_dir_fd=dir_fd, dst_dir_fd=dir_fd,
                    follow_symlinks=False)
        except FileExistsError:
            kept = "%s.kept-%d" % (name, n)
            continue
        except OSError:
            break
        try:
            os.unlink(aside, dir_fd=dir_fd)
        except OSError:
            pass
        if kept != name:
            sys.stderr.write("safe-paths: a newer file took the name of %s; "
                             "the one set aside is kept as %s\n" % (shown, kept))
        return
    fail("could not put %s back; it is kept as %s" % (shown, aside))


def not_as_expected(shown, expect):
    sys.stderr.write("safe-paths: %s is not %s, left alone\n"
                     % (shown, "absent" if expect == "absent" else "the file that was checked"))
    raise SystemExit(NOT_AS_EXPECTED)


def check_dir_fd(fd, shown):
    """Validate an already-open directory: the fstat is on the descriptor, so
    it describes the object we hold and will use, not a name."""
    st = os.fstat(fd)
    if not stat.S_ISDIR(st.st_mode):
        fail("not a directory: %s" % shown)
    if st.st_uid != os.geteuid():
        fail("not a directory we own: %s" % shown)
    if st.st_mode & FORBIDDEN_DIR_BITS:
        fail("refusing a group- or world-writable directory: %s (mode %04o)"
             % (shown, stat.S_IMODE(st.st_mode)))
    return st


def open_home():
    home = os.environ.get("HOME", "")
    if not home or not os.path.isabs(home):
        fail("$HOME is not an absolute path")
    try:
        fd = os.open(home, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    except OSError as exc:
        fail("cannot open $HOME (%s): %s" % (exc.strerror, home))
    check_dir_fd(fd, home)
    return fd, home


def split_under_home(target, home):
    target = os.path.normpath(target)
    if target != home and not target.startswith(home.rstrip("/") + "/"):
        fail("refusing to write outside $HOME: %s" % target)
    rel = target[len(home.rstrip("/")):].strip("/")
    parts = [p for p in rel.split("/") if p]
    for part in parts:
        if part in (".", ".."):
            fail("bad path component in %s" % target)
    return parts


def descend(target, create):
    """Walk from $HOME to target one component at a time, holding each
    directory open. Returns the descriptor for the final directory."""
    fd, home = open_home()
    shown = home
    try:
        for part in split_under_home(target, home):
            shown = shown + "/" + part
            child = open_child_dir(fd, part, shown, create)
            os.close(fd)
            fd = child
    except BaseException:
        os.close(fd)
        raise
    return fd


def open_child_dir(parent_fd, part, shown, create):
    try:
        child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW,
                        dir_fd=parent_fd)
    except OSError as exc:
        if exc.errno == errno.ELOOP:
            fail("refusing to go through a symlink: %s" % shown)
        if exc.errno == errno.ENOTDIR:
            fail("not a directory: %s" % shown)
        if exc.errno != errno.ENOENT:
            fail("cannot open %s (%s)" % (shown, exc.strerror))
        if not create:
            fail("no such directory: %s" % shown)
        child = make_child_dir(parent_fd, part, shown)
    check_dir_fd(child, shown)
    return child


def make_child_dir(parent_fd, part, shown):
    try:
        os.mkdir(part, 0o755, dir_fd=parent_fd)
    except FileExistsError:
        pass  # raced with someone else creating it; the open below decides
    except OSError as exc:
        fail("cannot create %s (%s)" % (shown, exc.strerror))
    try:
        child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW,
                        dir_fd=parent_fd)
    except OSError as exc:
        fail("cannot open %s after creating it (%s)" % (shown, exc.strerror))
    # mkdir's mode is masked by the umask; restate it on the descriptor so a
    # restrictive umask does not leave a directory the checks then reject.
    try:
        os.fchmod(child, 0o755)
    except OSError:
        pass
    return child


def check_name(name):
    if not name or "/" in name or name in (".", ".."):
        fail("bad file name: %s" % name)
    return name


def refuse_symlink_at(dir_fd, name, shown):
    try:
        st = os.lstat(name, dir_fd=dir_fd)
    except FileNotFoundError:
        return None
    except OSError as exc:
        fail("cannot inspect %s (%s)" % (shown, exc.strerror))
    if stat.S_ISLNK(st.st_mode):
        fail("refusing to replace a symlink: %s" % shown)
    return st


def replacement_mode(mode, *existing):
    """The mode for a file that replaces DIR/NAME: never looser than the file
    it replaces. Rewriting a 0600 config must not hand it out as 0644, so the
    requested bits are narrowed by every mode the file was seen with."""
    for st in existing:
        if st is not None:
            mode &= stat.S_IMODE(st.st_mode)
    return mode


def put(target_dir, name, mode, expect=None):
    check_name(name)
    check_expect(expect)
    dir_fd = descend(target_dir, create=True)
    shown = target_dir.rstrip("/") + "/" + name
    tmp_name = None
    try:
        before = refuse_symlink_at(dir_fd, name, shown)
        tmp_name, tmp_fd = create_temp(dir_fd, name, shown)
        with os.fdopen(tmp_fd, "wb") as out:
            data = sys.stdin.buffer.read()
            out.write(data)
            out.flush()
            # Re-check immediately before the rename: a symlink that appeared
            # while we were writing must not be replaced silently either, and
            # a mode narrowed meanwhile is kept as well.
            after = refuse_symlink_at(dir_fd, name, shown)
            os.fchmod(out.fileno(), replacement_mode(mode, before, after))
            os.fsync(out.fileno())
            if expect == "absent":
                # link() refuses an existing name in the same step that
                # creates it, where a check followed by rename() would not.
                try:
                    os.link(tmp_name, name, src_dir_fd=dir_fd, dst_dir_fd=dir_fd,
                            follow_symlinks=False)
                except FileExistsError:
                    not_as_expected(shown, expect)
                os.unlink(tmp_name, dir_fd=dir_fd)
                tmp_name = None
                return
            if expect is None:
                os.rename(tmp_name, name, src_dir_fd=dir_fd, dst_dir_fd=dir_fd)
                tmp_name = None
                return
            aside = displace(dir_fd, name, expect, shown)
            try:
                os.link(tmp_name, name, src_dir_fd=dir_fd, dst_dir_fd=dir_fd,
                        follow_symlinks=False)
            except FileExistsError:
                # A newer file took NAME after the checked one moved aside;
                # the checked one was what the caller may replace anyway.
                os.unlink(aside, dir_fd=dir_fd)
                not_as_expected(shown, expect)
            except OSError as exc:
                put_back(dir_fd, aside, name, shown)
                fail("could not write %s (%s)" % (shown, exc.strerror))
            os.unlink(aside, dir_fd=dir_fd)
    finally:
        if tmp_name is not None:
            try:
                os.unlink(tmp_name, dir_fd=dir_fd)
            except OSError:
                pass
        os.close(dir_fd)


def create_temp(dir_fd, name, shown):
    for _ in range(64):
        candidate = ".%s.%s" % (name, os.urandom(6).hex())
        try:
            fd = os.open(candidate,
                         os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                         0o600, dir_fd=dir_fd)
        except FileExistsError:
            continue
        except OSError as exc:
            fail("cannot create a temporary beside %s (%s)"
                 % (shown, exc.strerror))
        return candidate, fd
    fail("cannot create a temporary beside %s" % shown)


def drop(target_dir, name, expect=None):
    # Removal is best effort by design: a target that is already gone, or a
    # directory we do not own, is not an error worth stopping an uninstall.
    # Only a conditional removal reports a file that is not as expected.
    if not name or "/" in name or name in (".", ".."):
        return
    if expect is not None and not check_expect(expect).startswith("sha256:"):
        fail("bad expectation: %s" % expect)
    try:
        dir_fd = descend(target_dir, create=False)
    except SystemExit:
        return
    try:
        try:
            st = os.lstat(name, dir_fd=dir_fd)
        except FileNotFoundError:
            if expect is not None:
                not_as_expected(target_dir.rstrip("/") + "/" + name, expect)
            return
        if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
            if expect is not None:
                not_as_expected(target_dir.rstrip("/") + "/" + name, expect)
            return
        if expect is not None:
            shown = target_dir.rstrip("/") + "/" + name
            aside = displace(dir_fd, name, expect, shown)
            try:
                os.unlink(aside, dir_fd=dir_fd)
            except OSError as exc:
                put_back(dir_fd, aside, name, shown)
                fail("cannot remove %s (%s)" % (shown, exc.strerror))
            return
        os.unlink(name, dir_fd=dir_fd)
    except OSError as exc:
        if expect is not None:
            fail("cannot remove %s/%s (%s)" % (target_dir.rstrip("/"), name, exc.strerror))
    finally:
        os.close(dir_fd)


def main(argv):
    if len(argv) < 2:
        fail("usage: safe-paths.py dir|put|drop ...")
    action = argv[1]
    if action == "dir" and len(argv) == 3:
        os.close(descend(argv[2], create=True))
    elif action == "put" and len(argv) in (5, 6):
        try:
            mode = int(argv[4], 8)
        except ValueError:
            fail("bad mode: %s" % argv[4])
        if mode & ~0o7777:
            fail("bad mode: %s" % argv[4])
        put(argv[2], argv[3], mode, argv[5] if len(argv) == 6 else None)
    elif action in ("drop",) and len(argv) in (4, 5):
        drop(argv[2], argv[3], argv[4] if len(argv) == 5 else None)
    else:
        fail("usage: safe-paths.py dir|put|drop ...")


if __name__ == "__main__":
    main(sys.argv)
