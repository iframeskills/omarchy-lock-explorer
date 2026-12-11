#!/bin/bash
# Parse every .qml file with qmllint and fail on the ones that cannot be read
# at all, on imports that nothing in the file uses, and on aliases and members
# that another .qml file of the repo does not have. Run by make test.
#
# usage: qml-syntax-check.sh [FILE...]   Check only these files, named from the
#                                        repo root. Without one, check them all.
#
# The other warnings qmllint is better known for are left alone. The
# designs import Quickshell and the shell's own qs.Commons, neither of which
# is on qmllint's import path, so every file would otherwise arrive buried under
# unresolved imports and unqualified lookups. A file that will not parse is a
# file the lock screen cannot load, and that is worth a red build on its own.
#
# qmllint is in qt6-declarative-dev-tools on Debian/Ubuntu and qt6-declarative
# on Arch; it may be on PATH or under a Qt libexec directory.
set -uo pipefail
cd "$(dirname "$(realpath "$0")")/.." || exit 1

qmllint=""
for candidate in qmllint qmllint-qt6 /usr/lib/qt6/bin/qmllint /usr/lib/qt6/libexec/qmllint; do
  if command -v "$candidate" >/dev/null 2>&1; then
    qmllint="$candidate"
    break
  fi
done

if [[ -z $qmllint ]]; then
  echo "note: qmllint not installed, skipping"
  exit 0
fi

files=("$@")
(( $# )) || mapfile -t files < <(find . -name '*.qml' -not -path './.git/*' | sort)
if (( ${#files[@]} == 0 )); then
  echo "no QML files found"
  exit 1
fi

# --json - writes the report to stdout. qmllint exits non-zero for warnings
# too, so the reports decide, not the exit code.
reports=$(mktemp -d) || exit 1
trap 'rm -rf "$reports"' EXIT

# With the installed shell as `qs`, qmllint can also tell when qs.Commons and
# qs.Ui are not used. Without it, only the other imports are judged.
mkdir "$reports/imports"
[[ -d /usr/share/omarchy/shell ]] && ln -s /usr/share/omarchy/shell "$reports/imports/qs"
shards=8
for (( shard = 0; shard < shards && shard < ${#files[@]}; shard++ )); do
  part=()
  for (( at = shard; at < ${#files[@]}; at += shards )); do part+=("${files[at]}"); done
  "$qmllint" --json - -I "$reports/imports" "${part[@]}" >"$reports/$shard.json" 2>/dev/null &
done
wait

cat "$reports"/*.json | python3 extras/qml-syntax-report.py "${#files[@]}"
