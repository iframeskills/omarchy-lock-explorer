const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, describe, test } = require("node:test");
const { copyPlugin, offscreenWindow, quickshellSkip, runProbe } = require("./quickshell-probe.cjs");

const extras = path.join(__dirname, "..", "extras");
const found = spawnSync("bash", ["-c", "PATH=$PATH:/usr/lib/qt6/bin:/usr/lib/qt6/libexec; command -v qmllint || command -v qmllint-qt6"], { encoding: "utf8" });
const skip = found.status === 0 ? false : "qmllint is not installed";
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lock-explorer-contracts-"));
const lintLog = path.join(scratch, "linted");
if (!skip) {
  fs.writeFileSync(path.join(scratch, "qmllint"), `#!/bin/bash
for arg; do [[ $arg == *.qml ]] && echo "$arg" >>"${lintLog}"; done
exec "${found.stdout.trim()}" "$@"
`, { mode: 0o755 });
  process.env.PATH = `${scratch}:${process.env.PATH}`;
}

function check(dir, files) {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [path.join(dir, "extras", "qml-syntax-check.sh"), ...files], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, output }));
  });
}

function brokenCopy(file, from, to) {
  const dir = fs.mkdtempSync(path.join(scratch, "copy-"));
  copyPlugin(dir, [[file, from, to]]);
  fs.mkdirSync(path.join(dir, "extras"));
  for (const script of ["qml-syntax-check.sh", "qml-syntax-report.py"]) fs.copyFileSync(path.join(extras, script), path.join(dir, "extras", script));
  return dir;
}

const windowProbe = `import QtQuick
Item {
  id: top
  readonly property var marker: ({ tag: "explorer-root" })
  ExplorerWindow { id: win; root: top.marker }
  function modules(o, out) {
    if (!o) return out
    if ("root" in o) out.push({ type: String(o).split(/_QMLTYPE_|\\(/)[0], ok: o.root === top.marker })
    var kids = o.data || []
    for (var i = 0; i < kids.length; i++) modules(kids[i], out)
    return out
  }
  Component.onCompleted: console.warn("RESULT " + JSON.stringify({ window: win.root === top.marker, modules: modules(win.card, []) }))
}
`;

function nestedRoots(edits = []) {
  return runProbe(windowProbe, [...offscreenWindow("ExplorerWindow.qml"), ...edits]);
}

const cardModules = ["ExplorerBootPage", "ExplorerCard", "ExplorerGrid", "ExplorerHeader", "ExplorerPreviewPanel", "ExplorerSettingsPage", "ExplorerSettingsPane"];

describe("module contracts", { concurrency: true }, () => {
  const broken = {
    "an alias to a renamed module property": ["Service.qml", "property alias shell: settingsStore.shell", "property alias shell: settingsStore.shellRenamed",
      /Service\.qml:\d+:\d+: Cannot resolve alias "shell"/],
    "a forwarder to a missing module method": ["Explorer.qml", "return navigation.nextTourStep()", "return navigation.nextTourStepRenamed()",
      /Explorer\.qml:\d+:\d+: Member "nextTourStepRenamed" not found on type "ExplorerNavigation"/],
    "a design that uses a missing member of the design base": ["designs/Seismograph.qml", "lock.deepen(", "lock.deepenRenamed(",
      /Seismograph\.qml:\d+:\d+: Member "deepenRenamed" not found on type "Seismograph"/],
  };
  for (const [label, [file, from, to, finding]] of Object.entries(broken)) {
    test(`the QML check rejects ${label}`, { skip }, async () => {
      const { status, output } = await check(brokenCopy(file, from, to), [file]);
      assert.equal(status, 1);
      assert.match(output, finding);
    });
  }

  test("every module nested in the explorer window receives the explorer root", { skip: quickshellSkip }, async () => {
    const result = await nestedRoots();
    assert.equal(result.window, true);
    assert.deepEqual([...new Set(result.modules.map((m) => m.type))].filter((t) => cardModules.includes(t)).sort(), cardModules);
    assert.deepEqual(result.modules.filter((m) => !m.ok), []);
  });

  test("the root check rejects a nested module that binds root to itself", { skip: quickshellSkip }, async () => {
    const result = await nestedRoots([["ExplorerSettingsPane.qml", "ExplorerSettingsPage { id: settingsPage; root: settingsPane.root }", "ExplorerSettingsPage { id: settingsPage; root: root }"]]);
    assert.deepEqual(result.modules.filter((m) => !m.ok).map((m) => m.type), ["ExplorerSettingsPage"]);
  });

  test("the root check rejects an explorer window that binds the card root to itself", { skip: quickshellSkip }, async () => {
    const result = await nestedRoots([["ExplorerWindow.qml", "ExplorerCard { id: card; root: panel.root }", "ExplorerCard { id: card; root: root }"]]);
    assert.equal(result.window, true);
    assert.equal(result.modules[0].type, "ExplorerCard");
    assert.deepEqual(result.modules.filter((m) => m.ok), []);
  });

  after(() => {
    const linted = skip ? [] : fs.readFileSync(lintLog, "utf8").trim().split("\n");
    fs.rmSync(scratch, { recursive: true, force: true });
    if (!skip) assert.deepEqual(linted.sort(), Object.values(broken).map(([file]) => file).sort(), "extras-scripts.test.cjs lints the whole repo once, so lint only the edited file of each broken copy here");
  });
});
