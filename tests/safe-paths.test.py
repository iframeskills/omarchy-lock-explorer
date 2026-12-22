import hashlib
import importlib.util
import os
from pathlib import Path
import stat
import subprocess
import tempfile
import time
import unittest
from unittest import mock

HELPER = Path(__file__).resolve().parents[1] / "extras/safe-paths.py"
spec = importlib.util.spec_from_file_location("safe_paths", HELPER)
safe_paths = importlib.util.module_from_spec(spec)
spec.loader.exec_module(safe_paths)


class SafePathsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.home = Path(self.tmp.name) / "home"
        self.home.mkdir(mode=0o755)
        self.outside = Path(self.tmp.name) / "outside"
        self.outside.mkdir()

    def tearDown(self):
        for path in self.home.rglob("*"):
            if path.is_dir() and not path.is_symlink():
                path.chmod(0o755)
        self.tmp.cleanup()

    def run_helper(self, *args, data=b"PAYLOAD", home=None, umask=None):
        env = dict(os.environ, HOME=str(self.home) if home is None else home)
        result = subprocess.run(["python3", str(HELPER), *map(str, args)], input=data,
                                capture_output=True, env=env, cwd=self.tmp.name,
                                preexec_fn=(lambda: os.umask(umask)) if umask is not None else None)
        return result.returncode, result.stderr.decode()

    def refused(self, message, *args, **kwargs):
        code, err = self.run_helper(*args, **kwargs)
        self.assertEqual(code, 1, err)
        self.assertIn(message, err)
        self.assertNotIn("Traceback", err)
        return err

    def test_put_writes_and_dir_creates(self):
        self.assertEqual(self.run_helper("put", str(self.home) + "/a/./x/../b/", "out.txt", "0644")[0], 0)
        self.assertEqual((self.home / "a/b/out.txt").read_bytes(), b"PAYLOAD")
        self.assertFalse((self.home / "a/x").exists())
        self.assertEqual(self.run_helper("dir", self.home / "made")[0], 0)
        self.assertTrue((self.home / "made").is_dir())

    def test_new_directories_are_0755_under_a_strict_umask(self):
        self.assertEqual(self.run_helper("dir", self.home / "x/y", umask=0o077)[0], 0)
        self.assertEqual(stat.S_IMODE((self.home / "x/y").stat().st_mode), 0o755)

    def test_home_must_be_an_absolute_owned_directory(self):
        (Path(self.tmp.name) / "rel").mkdir()
        self.refused("$HOME is not an absolute path", "dir", "rel/x", home="rel")
        self.refused("$HOME is not an absolute path", "dir", "/x", home="")
        link = Path(self.tmp.name) / "homelink"
        link.symlink_to(self.home)
        self.refused("cannot open $HOME", "dir", link / "x", home=str(link))
        self.home.chmod(0o777)
        self.refused("refusing a group- or world-writable directory: %s" % self.home,
                     "dir", self.home / "x")
        self.assertFalse((self.home / "x").exists())

    def test_refusals_name_the_component(self):
        (self.home / "link").symlink_to(self.outside)
        self.refused("not a directory: %s/link" % self.home,
                     "put", self.home / "link/deep", "out.txt", "0644")
        (self.home / "file").write_text("x")
        self.refused("not a directory: %s/file" % self.home, "dir", self.home / "file/x")
        (self.home / "shut").mkdir()
        (self.home / "shut/in").mkdir()
        (self.home / "shut").chmod(0o600)
        self.refused("cannot open %s/shut/in" % self.home, "dir", self.home / "shut/in")
        (self.home / "ro").mkdir()
        (self.home / "ro").chmod(0o500)
        self.refused("cannot create %s/ro/new" % self.home, "dir", self.home / "ro/new")
        self.assertEqual(list(self.outside.iterdir()), [])

    def test_a_directory_without_search_cannot_be_inspected(self):
        (self.home / "nosearch").mkdir()
        (self.home / "nosearch").chmod(0o600)
        self.refused("cannot inspect", "put", self.home / "nosearch", "out.txt", "0644")

    def test_file_names_are_bare(self):
        (self.home / "d").mkdir()
        (self.home / "d/sub").symlink_to(self.outside)
        for name in ("sub/out.txt", "", ".", ".."):
            with self.subTest(name=name):
                self.refused("bad file name", "put", self.home / "d", name, "0644")
        self.assertEqual(list(self.outside.iterdir()), [])

    def test_a_symlink_at_the_name_is_refused_cleanly(self):
        (self.home / "d").mkdir()
        (self.home / "d/out.txt").symlink_to(self.outside / "victim")
        self.refused("refusing to replace a symlink", "put", self.home / "d", "out.txt", "0644")
        self.assertFalse((self.outside / "victim").exists())

    def test_a_symlink_that_appears_during_the_write_leaves_no_temporary(self):
        target = self.home / "d"
        target.mkdir()
        env = dict(os.environ, HOME=str(self.home))
        proc = subprocess.Popen(["python3", str(HELPER), "put", str(target), "out.txt", "0644"],
                                stdin=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
        proc.stdin.write(b"PAY")
        proc.stdin.flush()
        deadline = time.time() + 5
        while not any(p.name.startswith(".out.txt.") for p in target.iterdir()) and time.time() < deadline:
            time.sleep(0.01)
        (target / "out.txt").symlink_to(self.outside / "victim")
        _, err = proc.communicate(b"LOAD")
        self.assertEqual(proc.returncode, 1)
        self.assertIn("refusing to replace a symlink", err.decode())
        self.assertEqual(sorted(p.name for p in target.iterdir()), ["out.txt"])
        self.assertFalse((self.outside / "victim").exists())

    def test_drop_removes_only_our_plain_file(self):
        (self.home / "d").mkdir()
        (self.home / "d/sub").symlink_to(self.outside)
        (self.outside / "victim").write_text("x")
        self.assertEqual(self.run_helper("drop", self.home / "d", "sub/victim")[0], 0)
        self.assertTrue((self.outside / "victim").exists())
        os.mkfifo(self.home / "d/pipe")
        (self.home / "d/link").symlink_to(self.outside / "victim")
        for name in ("pipe", "link"):
            self.assertEqual(self.run_helper("drop", self.home / "d", name)[0], 0)
            self.assertTrue(os.path.lexists(self.home / "d" / name), name)
        (self.home / "d/plain").write_text("x")
        self.assertEqual(self.run_helper("drop", self.home / "d", "plain")[0], 0)
        self.assertFalse((self.home / "d/plain").exists())

    def test_drop_in_a_missing_directory_succeeds_without_creating_it(self):
        self.assertEqual(self.run_helper("drop", self.home / "gone", "x")[0], 0)
        self.assertFalse((self.home / "gone").exists())

    # A boot layout's lock design twin is replaced or removed only while it is
    # the file that was checked; a file written since is left alone (exit 3).
    def test_a_conditional_write_or_removal_leaves_a_changed_file_alone(self):
        d = self.home / "d"
        d.mkdir()
        (d / "mine.qml").write_bytes(b"MINE")
        checked = "sha256:" + "0" * 64
        for args in (("put", d, "mine.qml", "0644", "absent"), ("put", d, "mine.qml", "0644", checked),
                     ("drop", d, "mine.qml", checked)):
            with self.subTest(args=args):
                code, err = self.run_helper(*args)
                self.assertEqual(code, 3, err)
                self.assertEqual((d / "mine.qml").read_bytes(), b"MINE")
        self.assertEqual([p.name for p in d.iterdir()], ["mine.qml"])
        self.assertEqual(self.run_helper("put", d, "mine.qml", "0644", "sha256:" + hashlib.sha256(b"MINE").hexdigest())[0], 0)
        self.assertEqual((d / "mine.qml").read_bytes(), b"PAYLOAD")
        self.assertEqual(self.run_helper("put", d, "new.qml", "0644", "absent")[0], 0)
        self.assertEqual((d / "new.qml").read_bytes(), b"PAYLOAD")
        self.assertEqual(self.run_helper("drop", d, "new.qml", "sha256:" + hashlib.sha256(b"PAYLOAD").hexdigest())[0], 0)
        self.assertFalse((d / "new.qml").exists())
        self.refused("bad expectation: sha256:xyz", "put", d, "x", "0644", "sha256:xyz")

    # The checked file is moved aside before its bytes are checked, so an editor
    # saving the name meanwhile writes a new file, which is kept; changed bytes
    # moved aside go back, or stay beside the newer file as NAME.kept-1. Only a
    # removal of the checked file still succeeds (exit 0); the rest exit 3.
    def test_a_file_saved_while_the_checked_one_is_aside_is_kept(self):
        d = self.home / "d"
        d.mkdir()
        twin = "sha256:" + hashlib.sha256(b"TWIN").hexdigest()
        real_holds = safe_paths.holds
        cases = [
            ("put, an editor saves meanwhile", b"TWIN", True, lambda: safe_paths.put(str(d), "x.qml", 0o644, twin),
             3, {"x.qml": b"EDITOR"}),
            ("drop, an editor saves meanwhile", b"TWIN", True, lambda: safe_paths.drop(str(d), "x.qml", twin),
             0, {"x.qml": b"EDITOR"}),
            ("put, the file had changed", b"MINE", False, lambda: safe_paths.put(str(d), "x.qml", 0o644, twin),
             3, {"x.qml": b"MINE"}),
            ("drop, the file had changed", b"MINE", False, lambda: safe_paths.drop(str(d), "x.qml", twin),
             3, {"x.qml": b"MINE"}),
            ("put, changed and an editor saves meanwhile", b"MINE", True,
             lambda: safe_paths.put(str(d), "x.qml", 0o644, twin), 3, {"x.qml": b"EDITOR", "x.qml.kept-1": b"MINE"}),
            ("put, unchanged", b"TWIN", False, lambda: safe_paths.put(str(d), "x.qml", 0o644, twin),
             0, {"x.qml": b"NEW TWIN"}),
        ]
        for name, start, editor, act, code, left in cases:
            with self.subTest(name):
                for f in d.iterdir():
                    f.unlink()
                (d / "x.qml").write_bytes(start)

                def check(dir_fd, aside, expect):
                    if editor:
                        (d / "x.qml").write_bytes(b"EDITOR")
                    return real_holds(dir_fd, aside, expect)

                stdin = mock.Mock(buffer=__import__("io").BytesIO(b"NEW TWIN"))
                with mock.patch.dict(os.environ, HOME=str(self.home)), mock.patch.object(safe_paths, "holds", check), \
                        mock.patch("sys.stdin", stdin), mock.patch("sys.stderr"):
                    try:
                        act()
                        status = 0
                    except SystemExit as stop:
                        status = stop.code
                self.assertEqual(status, code)
                self.assertEqual({f.name: f.read_bytes() for f in d.iterdir()}, left)

    # A step that fails after the file moved aside gives it back under its
    # name, or stops naming where it is; it is never left hidden and unnamed.
    def test_a_file_set_aside_is_given_back_when_a_later_step_fails(self):
        d = self.home / "d"
        d.mkdir()
        twin = "sha256:" + hashlib.sha256(b"TWIN").hexdigest()
        real_link, real_unlink = os.link, os.unlink

        def unreadable(dir_fd, aside, expect):
            raise PermissionError(13, "Permission denied")

        def link_fails(target):
            def link(src, dst, **kw):
                if dst == target:
                    raise PermissionError(13, "Permission denied")
                return real_link(src, dst, **kw)
            return link

        def unlink_aside_fails(path, **kw):
            if path.endswith(".aside"):
                raise PermissionError(13, "Permission denied")
            return real_unlink(path, **kw)

        cases = [
            ("the check cannot read it", b"TWIN", {"holds": unreadable},
             lambda: safe_paths.put(str(d), "x.qml", 0o644, twin), 3, {"x.qml": b"TWIN"}),
            ("the new file cannot be linked in", b"TWIN", {"link": link_fails("x.qml")},
             lambda: safe_paths.put(str(d), "x.qml", 0o644, twin), 1, None),
            ("the removal cannot unlink it", b"TWIN", {"unlink": unlink_aside_fails},
             lambda: safe_paths.drop(str(d), "x.qml", twin), 1, {"x.qml": b"TWIN"}),
            ("it cannot be put back", b"MINE", {"link": link_fails("x.qml")},
             lambda: safe_paths.put(str(d), "x.qml", 0o644, twin), 1, None),
        ]
        for name, start, patches, act, code, left in cases:
            with self.subTest(name):
                for f in d.iterdir():
                    f.unlink()
                (d / "x.qml").write_bytes(start)
                stdin = mock.Mock(buffer=__import__("io").BytesIO(b"NEW TWIN"))
                err = __import__("io").StringIO()
                with mock.patch.dict(os.environ, HOME=str(self.home)), mock.patch("sys.stdin", stdin), \
                        mock.patch("sys.stderr", err), \
                        mock.patch.object(safe_paths, "holds", patches.get("holds", safe_paths.holds)), \
                        mock.patch.object(safe_paths.os, "link", patches.get("link", os.link)), \
                        mock.patch.object(safe_paths.os, "unlink", patches.get("unlink", os.unlink)):
                    try:
                        act()
                        status = 0
                    except SystemExit as stop:
                        status = stop.code
                self.assertEqual(status, code, err.getvalue())
                files = {f.name: f.read_bytes() for f in d.iterdir()}
                if left is not None and "unlink" in patches:
                    # No unlink works here, so a second name of the same
                    # file stays beside it.
                    self.assertEqual({k: files.get(k) for k in left}, left)
                elif left is not None:
                    self.assertEqual(files, left)
                else:
                    # Linking under the name failed, so the bytes stay at the
                    # private name, which the error names.
                    (aside, data), = files.items()
                    self.assertEqual(data, start)
                    self.assertIn("kept as " + aside, err.getvalue())

    def test_usage_and_mode_errors(self):
        for args in ((), ("dir",), ("dir", "a", "b"), ("put", "a", "b"), ("drop", "a"),
                     ("drop", "a", "b", "c", "d"), ("copy", "a", "b")):
            with self.subTest(args=args):
                self.refused("usage: safe-paths.py", *args)
        for mode in ("9", "17777"):
            with self.subTest(mode=mode):
                self.refused("bad mode: %s" % mode, "put", self.home / "d", "out.txt", mode)

    def test_an_open_directory_must_be_one_we_own(self):
        fd = os.open(self.home, os.O_RDONLY | os.O_DIRECTORY)
        try:
            self.assertIsNotNone(safe_paths.check_dir_fd(fd, "home"))
            with mock.patch.object(safe_paths.os, "geteuid", return_value=os.geteuid() + 1), \
                    mock.patch.object(safe_paths.sys, "stderr") as err:
                with self.assertRaises(SystemExit):
                    safe_paths.check_dir_fd(fd, "home")
                err.write.assert_called_with("safe-paths: not a directory we own: home\n")
        finally:
            os.close(fd)
        (self.home / "f").write_text("x")
        fd = os.open(self.home / "f", os.O_RDONLY)
        try:
            with mock.patch.object(safe_paths.sys, "stderr") as err:
                with self.assertRaises(SystemExit):
                    safe_paths.check_dir_fd(fd, "f")
                err.write.assert_called_with("safe-paths: not a directory: f\n")
        finally:
            os.close(fd)


if __name__ == "__main__":
    unittest.main()
