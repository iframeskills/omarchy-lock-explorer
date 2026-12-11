#!/bin/bash
# Lists the saved designer components for ServiceDesignFiles.qml, one per line:
# slug<TAB>json. The files the designer writes have no newlines in them;
# dropping them keeps a hand-edited one from splitting the listing.
#
# Plain files of at most 64 KiB only: a link, a FIFO or a huge file would hold
# the scan up. Bash reads them itself, so a file costs no process.
[[ $# -eq 1 ]] || { echo "usage: list-components.sh <folder>" >&2; exit 2; }

dir=$1
cap=65536
[[ -d $dir ]] || mkdir -p "$dir"

for file in "$dir"/*.json; do
  [[ -f $file && ! -L $file ]] || continue
  LC_ALL=C
  json=
  { IFS= read -r -N $((cap + 1)) json < "$file"; } 2>/dev/null
  (( ${#json} <= cap )) || continue
  slug=${file##*/}
  printf '%s\t%s\n' "${slug%.json}" "${json//$'\n'/}"
done
