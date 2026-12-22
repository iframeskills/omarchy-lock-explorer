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
  local _dn_designs="$HOME/.config/omarchy/lock-designs" _dn_layouts="$HOME/.config/omarchy/boot-designs" _dn_names=() _dn_f
  for _dn_f in "$_dn_designs"/*.qml "$_dn_layouts"/*.conf; do
    [[ -e $_dn_f || -L $_dn_f ]] || continue
    _dn_f=${_dn_f##*/}; _dn_names+=("${_dn_f%.*}")
  done
  (( ${#_dn_names[@]} )) || return 1
  printf '%s\n' "${_dn_names[@]}" | _design_ids | grep -qxF -- "$(printf '%s\n' "$1" | _design_ids)"
}
_design_ids() { LC_ALL=C tr '[:upper:]' '[:lower:]' | LC_ALL=C tr -cs '[:lower:][:digit:]\n' '-'; }

# claim_file DIR BASE SEP SUFFIX WRITER: writes a new file DIR/<name><SUFFIX>
# under the first of BASE, BASE<SEP>2, BASE<SEP>3... that design_name_taken
# does not refuse, with what WRITER <name> prints. A file that appears under
# the name meanwhile is never replaced; the next name is tried. Prints the name.
# The locals here carry a prefix: bash scoping is dynamic, so WRITER sees them
# and a plain name such as base would hide the caller's own variable. The
# linter, following this file from its callers, also takes a plain local for
# one of theirs.
claim_file() {
  local _cf_name=$2 _cf_n=1 _cf_rc
  while :; do
    if ! design_name_taken "$_cf_name"; then
      _cf_rc=0; "$5" "$_cf_name" | put_new "$1" "$_cf_name$4" || _cf_rc=$?
      (( _cf_rc == 3 )) || { (( _cf_rc == 0 )) && echo "$_cf_name"; return "$_cf_rc"; }
    fi
    _cf_n=$((_cf_n + 1)); _cf_name="$2$3$_cf_n"
  done
}
