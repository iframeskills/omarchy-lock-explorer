#!/bin/bash
# App launcher entry, icon and Omarchy menu entry (Style -> Lock Screen) for the
# explorer. A plugin cannot run anything when it is installed, so these are
# opt-in: the Settings tab's "Omarchy menu" row and `omarchy-shell lock
# setMenuEntry on` both come through here.
#   install.sh            add them
#   install.sh --remove   take them out again
#   install.sh --status   print "installed" or "missing"
#
# Everything written lands under $HOME through safe-paths.sh: an owner-checked
# directory chain with no symlinks, and atomic replacement from inside the
# target directory. A symlink sitting where one of our files should be is
# refused, never followed.
set -e
here=$(cd "$(dirname "$0")" && pwd)
apps=$HOME/.local/share/applications
icons=$HOME/.local/share/icons/hicolor/scalable/apps
extensions=$HOME/.config/omarchy/extensions
menu_name=omarchy-menu.jsonc
key='"style.lockscreen"'

# shellcheck source=extras/safe-paths.sh
source "$here/safe-paths.sh"

present() {
  [[ -f $apps/lock-screen-explorer.desktop && ! -L $apps/lock-screen-explorer.desktop ]] || return 1
  [[ -f $extensions/$menu_name && ! -L $extensions/$menu_name ]] || return 1
  grep -q "$key" "$extensions/$menu_name"
}

refresh() {
  update-desktop-database "$apps" 2>/dev/null || true
  gtk-update-icon-cache -q "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
  # Omarchy 4 re-reads the JSONC on request; older releases parse it on open.
  omarchy-menu refresh >/dev/null 2>&1 || true
}

# The menu file is read only when it is a plain file of ours.
read_menu() {
  local file=$extensions/$menu_name
  [[ -e $file ]] || { printf '{\n}\n'; return 0; }
  [[ -f $file && ! -L $file && -O $file ]] || fail "refusing to edit $file: not a plain file we own"
  cat -- "$file"
}

# Omarchy accepts comments on lines of their own only, so the closing brace of
# the menu is the last one that is not on such a line.
menu_awk='
  function comment(line) { return line ~ /^[[:space:]]*\/\// }
  function closing(  i) {
    for (i = n; i > 0 && (comment(lines[i]) || lines[i] !~ /}/); i--) {}
    return i
  }
  function before(i) {
    for (i--; i > 0 && (comment(lines[i]) || lines[i] ~ /^[[:space:]]*$/); i--) {}
    return i
  }
'

case "${1:-}" in
  --status)
    if present; then echo installed; else echo missing; fi
    exit 0
    ;;
  --remove)
    drop_file "$apps" lock-screen-explorer.desktop
    drop_file "$icons" lock-screen-explorer.svg
    if [[ -e $extensions/$menu_name ]] && read_menu | grep -q "$key"; then
      # Drop our line only; the rest of the file is the user's. The last entry
      # left before the closing brace loses its trailing comma.
      next=$(read_menu | awk -v k="$key" "$menu_awk"'
        { if (index($0, k) == 0) lines[++n] = $0 }
        END {
          last = closing(); prev = before(last)
          if (prev > 0 && lines[last] ~ /^[[:space:]]*}/) sub(/,[[:space:]]*$/, "", lines[prev])
          for (i = 1; i <= n; i++) print lines[i]
        }') || fail "could not update $extensions/$menu_name"
      printf '%s\n' "$next" | put_file "$extensions" "$menu_name"
    fi
    refresh
    echo "removed the launcher and Omarchy menu entries"
    exit 0
    ;;
  "") ;;
  *) echo "usage: install.sh [--remove|--status]" >&2; exit 2 ;;
esac

# A menu file that cannot be read stops here, before anything is written.
read_menu > /dev/null || fail "could not read $extensions/$menu_name"
put_file "$apps" lock-screen-explorer.desktop < "$here/lock-screen-explorer.desktop"
put_file "$icons" lock-screen-explorer.svg < "$here/lock-screen-explorer.svg"

if [[ -e $extensions/$menu_name ]] && read_menu | grep -q "$key"; then
  echo "menu entry already present"
else
  # insert before the final closing brace
  entry='  "style.lockscreen": {"icon":"󰌾","label":"Lock Screen","aliases":["lockscreen","lock-screen"],"description":"Preview and choose a lock screen design","action":"omarchy-shell lock explore"}'
  next=$(read_menu | awk -v e="$entry" "$menu_awk"'
    { lines[++n] = $0 }
    END {
      last = closing()
      if (last == 0 && before(n + 1) > 0) exit 1
      if (last == 0) { lines[++n] = "{"; lines[++n] = "}"; last = n }
      at = match(lines[last], /}[^}]*$/)
      if (substr(lines[last], 1, at - 1) ~ /[^[:space:]]/) {
        for (i = n++; i > last; i--) lines[i + 1] = lines[i]
        lines[last + 1] = substr(lines[last], at)
        lines[last] = substr(lines[last], 1, at - 1)
        sub(/[[:space:]]+$/, "", lines[last])
        last++
      }
      prev = before(last)
      if (prev > 0 && lines[prev] !~ /[{,][[:space:]]*$/) lines[prev] = lines[prev] ","
      for (i = 1; i < last; i++) print lines[i]
      print e
      for (i = last; i <= n; i++) print lines[i]
    }') || fail "$extensions/$menu_name has no closing brace"
  printf '%s\n' "$next" | put_file "$extensions" "$menu_name"
  echo "added Style -> Lock Screen to the Omarchy menu"
fi

refresh
echo "done. Open it from the app launcher (Lock Screen Explorer) or the Omarchy menu under Style."
