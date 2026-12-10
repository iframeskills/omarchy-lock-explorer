const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.join(__dirname, "..");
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

const bareCommons = Object.fromEntries(["Style", "Color", "Settings"].map((name) => [name, "pragma Singleton\nimport QtQml\nQtObject {}\n"]));

function runProbe(probe, edits = [], { commons = bareCommons, tools = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lock-explorer-probe-"));
  const shell = path.join(dir, "shell");
  copyPlugin(path.join(shell, "app"), edits);
  fs.writeFileSync(path.join(shell, "app", "Probe.qml"), probe);
  fs.writeFileSync(path.join(shell, "shell.qml"), 'import Quickshell\nimport "app"\nShellRoot { Probe {} }\n');
  fs.mkdirSync(path.join(shell, "Commons"));
  for (const [name, source] of Object.entries(commons)) fs.writeFileSync(path.join(shell, "Commons", `${name}.qml`), source);
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  for (const [name, source] of Object.entries(tools)) fs.writeFileSync(path.join(bin, name), source, { mode: 0o755 });
  fs.mkdirSync(path.join(shell, "Ui"));
  fs.writeFileSync(path.join(shell, "Ui", "BorderSurface.qml"), "import QtQuick\nRectangle {\n  property var borderSpec\n  property var padding\n  property real contentTopInset: 2\n  property real contentBottomInset: 2\n  property real contentLeftInset: 2\n  property real contentRightInset: 2\n}\n");
  const home = path.join(dir, "home");
  const runtime = path.join(dir, "runtime");
  fs.mkdirSync(home);
  fs.mkdirSync(runtime, { mode: 0o700 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: home, XDG_RUNTIME_DIR: runtime, XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_STATE_HOME: path.join(home, ".state"), XDG_CACHE_HOME: path.join(home, ".cache"), QT_QPA_PLATFORM: "offscreen" };
  delete env.WAYLAND_DISPLAY;
  delete env.DISPLAY;
  return new Promise((resolve, reject) => {
    const child = spawn("quickshell", ["-p", path.join(shell, "shell.qml")], { env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let result = null;
    const timer = setTimeout(() => child.kill("SIGKILL"), 30000);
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
    child.on("close", () => {
      clearTimeout(timer);
      fs.rmSync(dir, { recursive: true, force: true });
      if (result) resolve(result);
      else reject(new Error(`quickshell printed no result:\n${output.slice(-2000)}`));
    });
  });
}

module.exports = { copyPlugin, offscreenWindow, quickshellSkip, runProbe };
