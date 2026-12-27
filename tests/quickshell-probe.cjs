const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.join(__dirname, "..");
// Two independent deadlines, both in wall-clock time because a loaded machine
// takes seconds to read a design or build a page: a step waits stepLimitMs
// (40 s) for its condition before the probe reports it stuck, and runProbe
// rejects with that partial result. The process is killed after
// runLimitSeconds (120 s) however far it got, so a step begun after 80 s of
// the run has less than 40 s left and can be killed with no result.
const stepLimitMs = 40000;
const runLimitSeconds = 120;
// QML members for a probe that times an answer against a felt limit by wall
// clock. answerStep(name, act) is a probe step: it times one try of act, keeps the
// fastest in answers[name] and the count in tried[name], and puts itself back at
// the front of the steps until a try answers within the limit or twenty ran. A
// loaded machine shares its CPUs in bursts; tries one poll tick apart, with the
// shell idle in between, sample more of those moments than tries back to back.
// Each try is timed whole, CPU wait included.
const answerClock = (limitMs) => `  property var answers: ({})
  property var tried: ({})
  function answerStep(name, act) {
    var step = { ready: function() { return true }, then: function() {
      var n = tried[name] = (tried[name] || 0) + 1
      var at = Date.now()
      act(n - 1)
      var ms = Date.now() - at
      if (!(answers[name] <= ms)) answers[name] = ms
      if (answers[name] >= ${limitMs} && n < 20) rig.steps.unshift(step)
    } }
    return step
  }`;
const quickshellSkip = spawnSync("quickshell", ["--version"]).status === 0 ? false : "quickshell is not installed";

function copyPlugin(dir, edits = []) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(root).filter((name) => /\.(qml|js)$/.test(name)))
    fs.copyFileSync(path.join(root, name), path.join(dir, name));
  fs.cpSync(path.join(root, "designs"), path.join(dir, "designs"), { recursive: true });
  fs.cpSync(path.join(root, "explorer-strings"), path.join(dir, "explorer-strings"), { recursive: true });
  for (const [file, from, to] of edits) {
    const target = path.join(dir, file);
    const source = fs.readFileSync(target, "utf8");
    assert.ok(typeof from === "string" ? source.includes(from) : source.search(from) >= 0, `${file} no longer has the fixture line ${from}`);
    fs.writeFileSync(target, source.replace(from, to));
  }
}

function offscreenWindow(file) {
  return [
    [file, /^( *)PanelWindow \{$/m, "$1FloatingWindow {"],
    [file, /^ *anchors \{ top: true.*\n/m, ""],
    [file, /^ *exclusionMode:.*\n/m, ""],
    [file, /^ *WlrLayershell\..*\n/gm, ""],
  ];
}

const themedCommons = {
  Style: `pragma Singleton
import QtQml
QtObject {
  property int gapsOut: 5
  property int cornerRadius: 0
  readonly property QtObject spacing: QtObject { property int panelPadding: 14 }
  readonly property QtObject font: QtObject {
    property int baseSize: 14; property int caption: 11; property int bodySmall: 12; property int body: 14; property int subtitle: 16
    property int title: 18; property int heading: 22; property int display: 32; property int displayLarge: 48
    property string family: "monospace"; property string menuFamily: "monospace"
  }
  function space(px) { return Math.round(px) }
}
`,
  Color: `pragma Singleton
import QtQuick
QtObject {
  property color background: "#202020"; property color foreground: "#eeeeee"; property color accent: "#80c080"
  property color muted: "#888888"; property color urgent: "#e06060"
  readonly property QtObject menu: QtObject {
    property color background: "#202020"; property color text: "#eeeeee"; property color border: "#80c080"; property color scrim: "#80000000"
  }
  readonly property QtObject lock: QtObject {
    property color background: "#202020"; property color text: "#eeeeee"; property color borderActive: "#80c080"; property color borderError: "#e06060"
    property color placeholder: "#888888"; property color selection: "#446644"; property color textError: "#e06060"
  }
}
`,
  Border: `pragma Singleton
import QtQml
QtObject {
  function surfaceSpec() { return null }
  function widths() { return { left: 2, right: 2, top: 2, bottom: 2 } }
}
`,
};

const offscreenExplorer = [
  ...offscreenWindow("Explorer.qml"),
  ...offscreenWindow("ExplorerWindow.qml"),
  ["ExplorerWindow.qml", "  id: panel\n", "  id: panel\n  implicitWidth: 1920\n  implicitHeight: 1080\n"],
  ["Explorer.qml", "    interval: 40\n", "    interval: 5\n"],
];

const standInSessionLock = { "StandInSessionLock.qml": `import QtQuick
import Quickshell
Item {
  id: lock
  default property Component surface
  property bool locked: false
  property bool secure: false
  readonly property var window: loader.item
  signal lockStateChanged
  signal secureStateChanged
  function focused() {
    var at = window ? window.contentItem.Window.window.activeFocusItem : null
    return at !== null && at.echoMode !== undefined
  }
  onLockedChanged: {
    if (locked) {
      lockStateChanged()
      Qt.callLater(function() { lock.secure = lock.locked; lock.secureStateChanged() })
    } else if (secure) {
      secure = false
      secureStateChanged()
    }
  }
  LazyLoader { id: loader; active: lock.locked; component: lock.surface }
}
` };

const desktopCommands = ["omarchy-system-wake", "omarchy-system-reboot", "omarchy-system-shutdown", "omarchy-brightness-keyboard", "omarchy-brightness-display",
  "omarchy-hyprland-session-locked", "omarchy-shell", "omarchy-theme-bg-set", "omarchy-file-select", "omarchy-launch-editor", "hyprctl", "notify-send", "systemctl",
  "udevadm", "fprintd-list", "curl", "check-face", "check-fido2"];

const offscreenService = [
  ...offscreenWindow("ServicePreview.qml"),
  ["ServiceSessionLock.qml", "import Quickshell.Wayland\n", ""],
  ["ServiceSessionLock.qml", "  WlSessionLock {", "  StandInSessionLock {"],
  ["ServiceSessionLock.qml", "    WlSessionLockSurface {", "    FloatingWindow {\n      visible: true; implicitWidth: 1280; implicitHeight: 720"],
];

const bareCommons = Object.fromEntries(["Style", "Color", "Settings"].map((name) => [name, "pragma Singleton\nimport QtQml\nQtObject {}\n"]));

function runProbe(probe, edits = [], { commons = bareCommons, tools = {}, files = {}, home: homeFiles = {}, scale = 1 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lock-explorer-probe-"));
  const shell = path.join(dir, "shell");
  try {
    copyPlugin(path.join(shell, "app"), edits);
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  fs.writeFileSync(path.join(shell, "app", "Probe.qml"), probe);
  for (const [name, source] of Object.entries(files)) fs.writeFileSync(path.join(shell, "app", name), source);
  fs.writeFileSync(path.join(shell, "shell.qml"), 'import Quickshell\nimport "app"\nShellRoot { Probe {} }\n');
  fs.mkdirSync(path.join(shell, "Commons"));
  for (const [name, source] of Object.entries(commons)) fs.writeFileSync(path.join(shell, "Commons", `${name}.qml`), source);
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  for (const [name, source] of Object.entries(tools)) fs.writeFileSync(path.join(bin, name), source, { mode: 0o755 });
  // On a noexec temp mount PATH skips the stand-ins and reaches the real desktop commands.
  fs.writeFileSync(path.join(bin, ".runs"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  if (spawnSync(path.join(bin, ".runs")).status !== 0) { fs.rmSync(dir, { recursive: true, force: true }); throw new Error(`stand-in commands cannot run in ${bin}`); }
  fs.mkdirSync(path.join(shell, "Ui"));
  fs.writeFileSync(path.join(shell, "Ui", "BorderSurface.qml"), "import QtQuick\nRectangle {\n  property var borderSpec\n  property var padding\n  property real contentTopInset: 2\n  property real contentBottomInset: 2\n  property real contentLeftInset: 2\n  property real contentRightInset: 2\n}\n");
  const home = path.join(dir, "home");
  const runtime = path.join(dir, "runtime");
  fs.mkdirSync(home);
  for (const [name, source] of Object.entries(homeFiles)) {
    const file = path.join(home, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (typeof source === "function") source(file);
    else fs.writeFileSync(file, source);
  }
  fs.mkdirSync(runtime, { mode: 0o700 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: home, XDG_RUNTIME_DIR: runtime, XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_STATE_HOME: path.join(home, ".state"), XDG_CACHE_HOME: path.join(home, ".cache"), QT_QPA_PLATFORM: "offscreen", QT_SCALE_FACTOR: String(scale) };
  delete env.WAYLAND_DISPLAY;
  delete env.DISPLAY;
  delete env.QT_QPA_PLATFORMTHEME;
  return new Promise((resolve, reject) => {
    const child = spawn("timeout", ["--kill-after=1", String(runLimitSeconds), "quickshell", "-p", path.join(shell, "shell.qml")], { env, stdio: ["ignore", "pipe", "pipe"] });
    const killGroup = () => { try { process.kill(-child.pid, "SIGKILL"); } catch (error) { if (error.code !== "ESRCH") throw error; } };
    let output = "";
    let result = null;
    const read = (chunk) => {
      output += chunk;
      const match = /RESULT (\{.*\})/.exec(output);
      if (match && !result) {
        result = JSON.parse(match[1]);
        child.kill("SIGTERM");
      }
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.on("exit", killGroup);
    child.on("close", () => {
      fs.rmSync(dir, { recursive: true, force: true });
      if (result && result.stuck !== undefined) reject(new Error(`a probe step never came true: ${JSON.stringify(result)}`));
      else if (result) resolve(result);
      else reject(new Error(`quickshell printed no result:\n${output.slice(-2000)}`));
    });
  });
}

module.exports = { answerClock, copyPlugin, desktopCommands, offscreenExplorer, offscreenService, offscreenWindow, quickshellSkip, runProbe, standInSessionLock, stepLimitMs, themedCommons };
