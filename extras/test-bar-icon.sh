#!/bin/bash
set -uo pipefail

here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo=$(cd "$here/.." && pwd)
root=$(mktemp -d) || exit 1
trap 'rm -rf "$root"' EXIT

pass=0; fail_count=0
ok()  { pass=$((pass + 1));             printf '  ok   %s\n' "$1"; }
bad() { fail_count=$((fail_count + 1)); printf '  FAIL %s\n' "$1"; }
check() {
  local desc=$1; shift
  if "$@"; then ok "$desc"; else bad "$desc"; fi
}

mkdir -p "$root/bin"
cat > "$root/bin/omarchy-shell" <<'SH'
#!/bin/bash
echo "$*" >> "$SHELL_CALLS"
[[ $* == "shell reloadConfig" && -n ${RELOAD_FAILS:-} ]] && exit 1
[[ $* == "-q shell rescanPlugins" && -n ${RESCAN_FAILS:-} ]] && exit 1
exit 0
SH
chmod +x "$root/bin/omarchy-shell"
# On a noexec mount PATH would skip the stand-in and reach the real shell.
[[ -x $root/bin/omarchy-shell ]] && SHELL_CALLS=/dev/null "$root/bin/omarchy-shell" || { echo "the stand-in omarchy-shell cannot run in $root" >&2; exit 1; }
export PATH="$root/bin:$PATH" SHELL_CALLS="$root/calls"
export OMARCHY_PATH="$root/omarchy"
unset XDG_CONFIG_HOME

n=0
fresh() { n=$((n + 1)); export HOME="$root/home$n"; mkdir -p "$HOME"; config=$HOME/.config/omarchy/shell.json; : > "$SHELL_CALLS"; }
icon() { bash "$repo/extras/bar-icon.sh" "$@"; }
ours() { jq -c '[.bar.layout[][] | select(type == "object" and .id == "lock-explorer")]' "$config"; }

echo "bar-icon tests"

fresh
check "a fresh HOME reports missing" test "$(icon --status)" = missing
check "adding says so" test "$(icon)" = "The lock is on the bar"
check "then it reports installed" test "$(icon --status)" = installed
check "the entry points at this checkout's widget" \
  test "$(ours)" = "[{\"id\":\"lock-explorer\",\"source\":\"$repo/BarWidget.qml\",\"type\":\"qml\"}]"
check "an empty start gets the shell's own shape" \
  test "$(jq -c '{version, plugins, left: .bar.layout.left, center: .bar.layout.center}' "$config")" = \
  '{"version":1,"plugins":[],"left":[],"center":[]}'
check "the shell is asked to reload" test "$(cat "$SHELL_CALLS")" = "shell reloadConfig"
icon >/dev/null
check "adding twice keeps one entry" test "$(ours | jq length)" = 1
check "removing says so" test "$(icon --remove)" = "The lock is off the bar"
check "then it reports missing" test "$(icon --status)" = missing
check "and the entry is gone" test "$(ours)" = "[]"

fresh
mkdir -p "$OMARCHY_PATH/config/omarchy"
echo '{"bar":{"layout":{"left":[{"id":"workspaces"}],"right":["clock"]}},"theme":"x"}' > "$OMARCHY_PATH/config/omarchy/shell.json"
icon >/dev/null
check "without a file, the defaults are carried over" \
  test "$(jq -c '[.bar.layout.left, .bar.layout.right[0], .theme]' "$config")" = '[[{"id":"workspaces"}],"clock","x"]'
rm -rf "$OMARCHY_PATH"

fresh
mkdir -p "${config%/*}"
echo '{"bar":{"layout":{"left":[{"id":"mine"}],"center":"junk","right":[{"id":"lock-explorer","type":"qml","source":"old"}]}},"plugins":[{"id":"p"}]}' > "$config"
icon >/dev/null
check "the user's layout is kept and junk repaired" \
  test "$(jq -c '[.bar.layout.left, .bar.layout.center, .plugins]' "$config")" = '[[{"id":"mine"}],[],[{"id":"p"}]]'
check "a stale entry is replaced" test "$(ours | jq -r '.[].source')" = "$repo/BarWidget.qml"

fresh
mkdir -p "${config%/*}"
echo '{"bar":"junk"}' > "$config"
icon >/dev/null
check "a bar that is not an object is rebuilt" test "$(ours | jq length)" = 1

fresh
mkdir -p "$HOME/plug/extras"
cp "$repo/extras/bar-icon.sh" "$repo/extras/safe-paths.sh" "$repo/extras/safe-paths.py" "$HOME/plug/extras/"
bash "$HOME/plug/extras/bar-icon.sh" >/dev/null
check "a plugin under HOME is named with ~" test "$(ours | jq '.[].source == "~/plug/BarWidget.qml"')" = true

fresh
mkdir -p "${config%/*}" "$root/elsewhere$n"
echo '{"keep":true}' > "$root/elsewhere$n/shell.json"
ln -s "$root/elsewhere$n/shell.json" "$config"
out=$(icon 2>&1); rc=$?
check "a symlinked config is refused" test "$rc" = 1
check "... with the reason" grep -q "refusing to edit $config: not a plain file we own" <<<"$out"
check "... and its target is left alone" test "$(cat "$root/elsewhere$n/shell.json")" = '{"keep":true}'

fresh
mkdir -p "${config%/*}"
echo 'not json' > "$config"
out=$(icon 2>&1); rc=$?
check "a config that is not JSON is refused" test "$rc" = 1
check "... and kept as it was" test "$(cat "$config")" = "not json"

fresh
out=$(icon --bogus 2>&1 >/dev/null); rc=$?
check "an unknown option exits 2" test "$rc" = 2
check "... with the usage on stderr" test "$out" = "usage: bar-icon.sh [--remove | --status]"

fresh
mkdir -p "$root/nojq"
for tool in dirname cat python3; do ln -sf "$(type -P "$tool")" "$root/nojq/$tool"; done
out=$(PATH="$root/nojq" "$(type -P bash)" "$repo/extras/bar-icon.sh" 2>&1); rc=$?
check "a missing jq is reported" test "$rc:$out" = "1:bar-icon.sh: jq is not installed"

fresh
RELOAD_FAILS=1 icon >/dev/null
check "an older shell is asked to rescan plugins" \
  test "$(cat "$SHELL_CALLS")" = $'shell reloadConfig\n-q shell rescanPlugins'

fresh
out=$(RELOAD_FAILS=1 RESCAN_FAILS=1 icon); rc=$?
check "no shell to reload is not an error" test "$rc:$out" = "0:The lock is on the bar"

printf '\n%d passed, %d failed\n' "$pass" "$fail_count"
[[ $fail_count -eq 0 ]]
