#!/bin/bash
# Lists the user designs for ServiceDesignFiles.qml, one per line: the path,
# then "clip" and the clip's file name for a design built on ClipDesign, or
# "designer" for one made in the designer, separated by tabs.
#
# The whole folder is read by a single awk. The list is read again on every
# start and every time the explorer opens, so it must not cost a few processes
# per file.
[[ $# -eq 1 ]] || { echo "usage: list-designs.sh <folder>" >&2; exit 2; }

files=()
for file in "$1"/*.qml; do [[ -f $file ]] && files+=("$file"); done
(( ${#files[@]} )) || exit 0

LC_ALL=C exec awk '
BEGIN {
  for (i = 1; i < ARGC; i++) {
    named = 0; clip = ""; clipBased = 0; designer = 0
    while ((getline line < ARGV[i]) > 0) {
      if (!named && match(line, /clipName: "[^"]*"/)) {
        named = 1
        clip = substr(line, RSTART + 11, RLENGTH - 12)
        if (clip != "") break
      }
      if (index(line, "ClipDesign")) clipBased = 1
      if (index(line, "// designer:1:")) designer = 1
    }
    close(ARGV[i])
    if (clip != "") print ARGV[i] "\tclip\t" clip
    else if (clipBased) print ARGV[i] "\tclip"
    else if (designer) print ARGV[i] "\tdesigner"
    else print ARGV[i]
  }
}' "${files[@]}"
