#!/bin/bash
# Shared by every script in this plugin that writes a file the user owns:
# design copies, imported clips, boot previews, the launcher and menu entries.
# Source it, then use safe_dir and put_file instead of mkdir -p, cp and `>`.
#
# The rules, in one place:
#   - a target lives under $HOME, and every directory from $HOME down to it is
#     a real directory (never a symlink) that the calling user owns and that
#     no one else can write to; a missing one is created, anything else stops
#     the script before it writes;
#   - a file is replaced by writing a temporary file inside the target
#     directory and renaming it into place, both relative to a descriptor held
#     open on that directory, so a link swapped in after the check cannot
#     redirect the write;
#   - a symlink sitting where our file should be is refused, never followed.
#
# The walk itself lives in safe-paths.py, because holding a directory open and
# working relative to it needs openat/renameat, which bash has no way to call.
# Checking a pathname and then reopening it by name -- what this file used to
# do with `cd -P` -- leaves the checked directory and the written-to directory
# two different lookups, with room to swap a component in between.

_safe_paths_py="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/safe-paths.py"

fail() { echo "${0##*/}: $*" >&2; exit 1; }

# Fail closed rather than fall back to a path-based walk: python3 is already
# required elsewhere in the plugin (plymouth/cliptwin.sh reads the monitor
# list with it), so a missing one is a broken system, not a supported mode.
_safe_paths() {
  command -v python3 >/dev/null 2>&1 ||
    fail "python3 is required to write files safely and was not found"
  [[ -f $_safe_paths_py ]] || fail "missing helper: $_safe_paths_py"
  python3 "$_safe_paths_py" "$@"
}

# safe_dir DIR: ensure DIR exists under $HOME through a chain we own.
safe_dir() {
  _safe_paths dir "$1" || fail "unsafe directory: $1"
}

# put_file DIR NAME [MODE]: replace DIR/NAME with stdin, atomically, relative
# to a descriptor held on DIR. NAME is a bare file name, never a path. A file
# that already exists keeps its permissions where they are stricter than MODE.
put_file() {
  _safe_paths put "$1" "$2" "${3:-0644}" || fail "could not write $1/$2"
}

# drop_file DIR NAME: remove DIR/NAME when it is our plain file; a symlink in
# its place is left alone, and a directory we do not own is not entered.
drop_file() {
  _safe_paths drop "$1" "$2" || true
}

# put_new DIR NAME [MODE]: like put_file, for a file that must not exist yet.
# Returns 3 and writes nothing when something is already at NAME.
put_new() {
  local rc=0
  _safe_paths put "$1" "$2" "${3:-0644}" absent || rc=$?
  (( rc == 0 || rc == 3 )) || fail "could not write $1/$2"
  return "$rc"
}

# put_same DIR NAME SHA256 [MODE]: like put_file, but only replaces a plain
# file whose bytes still have that sha256. Returns 3 and writes nothing when
# the file changed since it was checked.
put_same() {
  local rc=0
  _safe_paths put "$1" "$2" "${4:-0644}" "sha256:$3" || rc=$?
  (( rc == 0 || rc == 3 )) || fail "could not write $1/$2"
  return "$rc"
}

# drop_same DIR NAME SHA256: like drop_file, but only removes a plain file
# whose bytes still have that sha256. Returns 3 when it changed.
drop_same() {
  local rc=0
  _safe_paths drop "$1" "$2" "sha256:$3" || rc=$?
  (( rc == 0 || rc == 3 )) || fail "could not remove $1/$2"
  return "$rc"
}

# design_name_taken NAME: a lock design or a boot layout already uses NAME,
# or a name that gives the same design id (Designs.fromUserFile: lowercase,
# each run of other characters one dash). A boot layout publishes its lock
# design twin under its own name, so the two folders share one set of names.
design_name_taken() {
  _id_in "$1" "" "$HOME/.config/omarchy/lock-designs" .qml ||
    _id_in "$1" "" "$HOME/.config/omarchy/boot-designs" .conf
}

# design_id_owned NAME: a lock design under another file name gives NAME's
# design id, so a twin written as NAME.qml would be a second design with it.
design_id_owned() {
  _id_in "$1" "$1" "$HOME/.config/omarchy/lock-designs" .qml
}

# _id_in NAME SKIP DIR SUFFIX: a DIR/<other><SUFFIX>, other than SKIP, has
# NAME's design id. Plain bash, so a save forks nothing for it.
_id_in() {
  local _ii_id _ii_f
  _ii_id=$(_design_id "$1")
  for _ii_f in "$3"/*"$4"; do
    [[ -e $_ii_f || -L $_ii_f ]] || continue
    _ii_f=${_ii_f##*/}; _ii_f=${_ii_f%"$4"}
    [[ $_ii_f != "$2" && $(_design_id "$_ii_f") == "$_ii_id" ]] && return 0
  done
  return 1
}
# Byte-wise, as the C locale reads a name: a letter outside ASCII is one or
# more dashes, squeezed to one like any other run.
_design_id() {
  local LC_ALL=C _di_s=$1
  _di_s=${_di_s,,}; _di_s=${_di_s//[^a-z0-9]/-}
  while [[ $_di_s == *--* ]]; do _di_s=${_di_s//--/-}; done
  printf '%s\n' "$_di_s"
}

# names_locked COMMAND...: runs COMMAND while holding the lock every writer in
# this plugin takes to pick a new design name, so two of them never settle on
# two file names with one design id. The lock is on the lock-designs folder
# itself, which every such writer reaches.
names_locked() {
  local _nl_fd _nl_rc=0
  safe_dir "$HOME/.config/omarchy/lock-designs"
  exec {_nl_fd}<"$HOME/.config/omarchy/lock-designs"
  flock "$_nl_fd" || fail "could not lock the design names"
  "$@" || _nl_rc=$?
  exec {_nl_fd}<&-
  return "$_nl_rc"
}

# claim_file DIR BASE SEP SUFFIX WRITER: writes a new file DIR/<name><SUFFIX>
# under the first of BASE, BASE<SEP>2, BASE<SEP>3... that design_name_taken
# does not refuse, with what WRITER <name> prints, holding names_locked. A
# file that appears under the name meanwhile is never replaced; the next name
# is tried. Prints the name.
# The locals here carry a prefix: bash scoping is dynamic, so WRITER sees them
# and a plain name such as base would hide the caller's own variable. The
# linter, following this file from its callers, also takes a plain local for
# one of theirs.
claim_file() { names_locked _claim_file "$@"; }
_claim_file() {
  local _cf_name=$2 _cf_n=1 _cf_rc
  while :; do
    if ! design_name_taken "$_cf_name"; then
      _cf_rc=0; "$5" "$_cf_name" | put_new "$1" "$_cf_name$4" || _cf_rc=$?
      (( _cf_rc == 3 )) || { (( _cf_rc == 0 )) && echo "$_cf_name"; return "$_cf_rc"; }
    fi
    _cf_n=$((_cf_n + 1)); _cf_name="$2$3$_cf_n"
  done
}
