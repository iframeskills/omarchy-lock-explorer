---
name: verify-lock-explorer
description: "Verify a change to omarchy-lock-explorer, the Omarchy shell plugin with the lock screen designs, the explorer overlay, the designer and the bar icon. Use in a gate run or after any edit to the QML, JS or extras scripts, to prove it with runs and keep evidence."
---

# Verify omarchy-lock-explorer

The repo is a Quickshell plugin that the running `omarchy-shell` loads from
`~/.config/omarchy/plugins`. Its surfaces are the lock screen, the explorer overlay
(`Explorer.qml`), the bar icon (`BarWidget.qml`) and the `omarchy-shell lock <command>` IPC.
Only the user's own shell runs these. Never install, reload or drive the user's shell, and
never lock the screen. Verification here runs the repo's checks and drives the extras
scripts in a throwaway `HOME`.

## Launch

`.claude/skills/verify-lock-explorer/verify.sh run` runs every step; bare `verify.sh` lists the others
and the `qmllint` it found. Exit 0 means every step passed.
If `qmllint` is missing, `extras/qml-syntax-check.sh` passes without parsing anything, so install `qt6-declarative` first.
Also needed: `node`, `python3`, `jq`, `shellcheck`.

## Evidence

Each step writes one `.log` to `/tmp/verify-lock-explorer-<timestamp>` (or `$VERIFY_EVIDENCE`).
Quote the `ok`/`FAIL` lines and the folder path in the gate report.
The bar icon drive also keeps `shell.json.after-add` and `shell.json.after-remove`; see `features/bar-icon.md`.

## Gotchas

- `extras/boot-vm-test.sh` and `extras/addon-vm-test.sh` boot QEMU and read the host UKI.
  Run them only for a change under `plymouth/`; they are slow and not part of `verify.sh`.
- The node tests drive QML in offscreen `quickshell` probes with stand-in theme components, and skip them when
  `quickshell` is missing: say "probes skipped", never "probes pass". They prove behavior, never looks: report a visual change as "parses, not looked at".
- `addBarIconOnceOnFirstStart()` in `ServiceSettingsStore.qml` runs its timers only in the shell;
  the bar icon drive proves only the script it calls. The `formal-bar-icon-first-start` skill covers the timers.
- A comment-only change in QML: the QML parse and the facade test are the proof.
