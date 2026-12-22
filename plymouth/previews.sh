#!/bin/bash
# Renders a preview thumbnail for every boot screen option into
# ~/.local/state/omarchy/lock-explorer-boot-previews/, one per option and
# theme, so the explorer can show what each would look like before applying
# anything. Existing previews for the current theme are kept, other themes'
# are pruned. Safe to re-run; does nothing privileged.
set -euo pipefail
here="$(dirname "$(realpath "$0")")"
# shellcheck source=extras/safe-paths.sh
source "$here/../extras/safe-paths.sh"

outdir="${1:-$HOME/.local/state/omarchy/lock-explorer-boot-previews}"
safe_dir "$outdir"
# Part of every preview file name and a find pattern: held to a name pattern.
theme=$(f="$HOME/.local/state/omarchy/current/theme.name"; [[ -f $f && ! -L $f ]] && head -c 128 -- "$f" | head -n 1) || true
[[ $theme =~ ^[A-Za-z0-9._-]{1,64}$ && $theme != *..* ]] || theme=unknown

find "$outdir" -name '*.png' ! -name "*-$theme.png" -delete 2>/dev/null || true

# Each thumbnail comes from its own processes and lands in its own file, so a
# few of them render side by side.
max_jobs=4
running=0
failed=0

background() {
  if (( running >= max_jobs )); then
    wait -n || failed=1
    running=$((running - 1))
  fi
  "$@" &
  running=$((running + 1))
}

# The stock splash ships with its own colors, but the thumbnail still gets a
# per-theme name so pruning and cache busting stay uniform.
stock="${OMARCHY_PATH:-$HOME/.local/share/omarchy}/default/plymouth"

render_stock() {
  local staging; staging=$(mktemp -d)
  if magick -size 720x405 xc:'#1a1b26' \
    \( "$stock/logo.png" -resize x120 \) -gravity center -geometry +0-30 -composite \
    \( "$stock/entry.png" -resize x26 \) -gravity center -geometry +0+60 -composite \
    "$staging/stock.png"; then
    put_file "$outdir" "stock-$theme.png" < "$staging/stock.png"
  fi
  rm -rf "$staging"
}

# render <preview file names> <generator> [argument...]: the generator gets a
# staging directory before its other arguments. One picture can have more than
# one name, with a / between them; a name that cannot be written leaves the
# others alone.
render() {
  local cards name generator="$2" staging status=0
  IFS=/ read -ra cards <<< "$1"; shift 2
  staging=$(mktemp -d)
  if PREVIEW_ONLY=1 bash "$generator" "$staging" "$@" >/dev/null 2>&1 && [[ -f $staging/preview.png ]]; then
    for name in "${cards[@]}"; do
      (put_file "$outdir" "$name" < "$staging/preview.png") || status=1
    done
  fi
  rm -rf "$staging"
  return "$status"
}

# Only the twin's picture: writing the twin itself is left to an explicit
# save of the layout, so a refresh never touches a design in lock-designs.
render_lock_preview() {
  bash "$here/custom/genlock.sh" preview "$@" >/dev/null 2>&1 || true
}

if [[ ! -f $outdir/stock-$theme.png && -f $stock/logo.png ]]; then
  background render_stock
fi

# A built-in clip design and the same clip in the user's folder look the same,
# so one render serves both cards. The generator ends with the clip it plays.
declare -A rendering=()
for gen in "$here"/*/generate.sh; do
  id=${gen%/generate.sh}; id=${id##*/}
  [[ $id == custom || -f $outdir/$id-$theme.png ]] && continue
  names="$id-$theme.png"
  if [[ $(<"$gen") =~ /cliptwin\.sh\".*\ ([A-Za-z0-9._-]+)$ ]]; then
    card="video-${BASH_REMATCH[1]}-$theme.png"
    if [[ ! -f $outdir/$card ]]; then names+="/$card"; rendering[$card]=1; fi
  fi
  background render "$names" "$gen"
done

# The user's own clips and boot layouts. Preview filenames swap ':' for '-'
# to stay filesystem friendly; the explorer does the same lookup.
for clip in "$HOME"/.config/omarchy/lock-videos/*.mp4 "$HOME"/.config/omarchy/lock-videos/*.webm \
            "$HOME"/.config/omarchy/lock-videos/*.mkv "$HOME"/.config/omarchy/lock-videos/*.mov; do
  name=${clip##*/}
  card="video-$name-$theme.png"
  [[ -f $clip && ! -f $outdir/$card && -z ${rendering[$card]:-} ]] || continue
  background render "$card" "$here/cliptwin.sh" "video:$name" "$name"
done

for conf in "$HOME"/.config/omarchy/boot-designs/*.conf; do
  [[ -f $conf ]] || continue
  name=${conf##*/}; name=${name%.conf}
  out="$outdir/custom-$name-$theme.png"
  if [[ ! -f $out || $out -ot $conf ]]; then
    background render "custom-$name-$theme.png" "$here/custom/generate.sh" "$conf" "custom:$name"
  fi
  # The picture of the matching lock screen, from the same layout.
  lock_out="$outdir/custom-$name-lock-$theme.png"
  if [[ ! -f $lock_out || $lock_out -ot $conf ]]; then
    background render_lock_preview "$conf" "$name" "$lock_out"
  fi
done

while (( running > 0 )); do
  wait -n || failed=1
  running=$((running - 1))
done
# A layout removed while this pass drew it leaves its pictures behind; the
# pass the removal asks for next takes them away. A name may itself end in
# -lock, so a picture stays while either reading of it has a layout.
layouts="$HOME/.config/omarchy/boot-designs"
for pic in "$outdir"/custom-*-"$theme".png; do
  [[ -f $pic ]] || continue
  name=${pic##*/custom-}; name=${name%-"$theme".png}
  [[ -f $layouts/$name.conf || ( $name == *-lock && -f $layouts/${name%-lock}.conf ) ]] || rm -f -- "$pic"
done
(( failed == 0 )) || exit 1
echo done
