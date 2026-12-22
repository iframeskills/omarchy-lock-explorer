const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, describe, test } = require("node:test");
const { loadLibrary } = require("./js-library.cjs");
const { quickshellSkip, runProbe, stepLimitMs, themedCommons } = require("./quickshell-probe.cjs");

const root = path.join(__dirname, "..");
const refuse = "#!/bin/sh\nexit 1\n";
const offline = { commons: themedCommons, tools: { curl: refuse, ttfx: refuse } };
const template = fs.readFileSync(path.join(root, "extras", "lock-designs", "MyDesign.qml"), "utf8");
const pluginId = "io.github.sirjul1337.lock-explorer";
const pluginImport = `../plugins/${pluginId}/designs`;
const Designer = loadLibrary(path.join(root, "Designer.js"));
const importFromCopy = ["LockHost.qml", "userFile.text()", `userFile.text().replace("${pluginImport}", Qt.resolvedUrl("designs"))`];
const unparsable = "import QtQuick\nItem { nonsense: 1 }\n";

const lockedWith = (design, steps) => `import QtQuick
import QtTest
import Quickshell
import Quickshell.Io
Item {
  id: rig
  property var host: lock.item
  property var submitted: []
  property var seen: ({})
  property double stepAt: Date.now()
  TestEvent { id: input }
  function type(text) { for (var i = 0; i < text.length; i++) input.keyClickChar(text[i], Qt.NoModifier, -1) }
  function enter() { input.keyClick(Qt.Key_Return, Qt.NoModifier, -1) }
  function focused() { var at = lock.Window.window.activeFocusItem; return at !== null && at.echoMode !== undefined }
  function shown() { return host.item ? String(host.item).replace(/_QMLTYPE.*/, "") : "emergency" }
  function run(command) { shell.command = command; shell.running = true }
  Process { id: shell }
  FloatingWindow {
    visible: true
    implicitWidth: 1920
    implicitHeight: 1080
    Item { id: elsewhere }
    Loader {
      id: lock
      anchors.fill: parent
      active: false
      sourceComponent: LockHost {
        loadBackground: false
        designId: "${design.id}"
        userDesigns: ${JSON.stringify(design.path ? [{ id: design.id, name: "Mine", tags: ["custom"], path: `file://${design.path}` }] : [])}
        onPasswordTextEdited: function(password) { passwordText = password }
        onSubmitPassword: function(password) { rig.submitted.push(password) }
      }
    }
  }
  property var steps: [
    { ready: function() { return true }, then: function() { lock.active = true } },
${steps}
  ]
  Timer {
    id: poll
    interval: 5; repeat: true; running: true
    onTriggered: {
      var stuck = !rig.steps[0].ready()
      if (stuck && Date.now() - rig.stepAt < ${stepLimitMs}) return
      stop()
      if (stuck) {
        rig.seen.stuck = rig.steps.length
        rig.steps = []
      } else {
        rig.steps.shift().then()
        rig.stepAt = Date.now()
      }
      if (rig.steps.length > 0) { start(); return }
      rig.seen.submitted = rig.submitted
      console.warn("RESULT " + JSON.stringify(rig.seen))
    }
  }
}
`;

const settled = "host.item !== null || host.loadError.length > 0";
const twoTries = `
    { ready: function() { return (${settled}) && focused() },
      then: function() { seen.shown = shown(); seen.error = host.loadError; type("ab"); enter(); host.authenticatingPassword = true } },
    { ready: function() { return !(shown() === "emergency" && focused()) },
      then: function() { host.authenticatingPassword = false; host.failureMessage = "Wrong password"; host.passwordText = "" } },
    { ready: focused, then: function() { type("c"); enter() } },`;
const bothTries = { submitted: ["ab", "c"] };

describe("a lock screen whose design does not load", { concurrency: true, skip: quickshellSkip }, () => {
  let dir;
  const write = (name, source) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, source);
    return { id: "my-design", path: file };
  };
  before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "lock-explorer-fallback-")); });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  test("a design of the user takes the password, also a key that comes before its file is read", async () => {
    const design = write("Mine.qml", template);
    const gate = path.join(dir, "gate");
    assert.equal(spawnSync("mkfifo", [gate]).status, 0);
    const slowRead = { head: `#!/bin/bash\nread -r < '${gate}'\nexec /usr/bin/head "$@"\n` };
    const { error, ...rest } = await runProbe(lockedWith(design, `
    { ready: focused, then: function() { seen.before = shown(); type("a"); run(["bash", "-c", 'echo > "$1"', "open", "${gate}"]) } },
    { ready: function() { return (${settled}) && focused() },
      then: function() { seen.after = shown(); seen.error = host.loadError; type("b"); enter() } },`), [importFromCopy], { ...offline, tools: { ...offline.tools, ...slowRead } });
    assert.equal(error, "");
    assert.deepEqual(rest, { before: "emergency", after: "Mine", submitted: ["ab"] });
  });

  for (const [label, name, kept] of [
    ["", "Drawn.qml", () => true],
    [" that has no password piece", "Bare.qml", (node) => node.kind !== "password"],
  ])
    test(`a design from the visual designer${label} takes the password`, async () => {
      const doc = Designer.starterDoc("Drawn");
      doc.nodes = doc.nodes.filter(kept);
      const { shown, ...rest } = await runProbe(lockedWith(write(name, Designer.generate(doc, pluginId)), twoTries), [importFromCopy], offline);
      assert.deepEqual({ shown, ...rest }, { shown: path.parse(name).name, error: "", ...bothTries });
    });

  test("a design of the user is read once and built once for a lock, and once more for an edit", async () => {
    const design = write("Once.qml", template);
    const edited = write("Once.edited", template.replace("DesignBase {", "DesignBase {\n  property bool edited: true")).path;
    const reads = write("reads", "").path;
    const countReads = { head: `#!/bin/bash\necho read >> '${reads}'\nexec /usr/bin/head "$@"\n` };
    const { builds } = await runProbe(lockedWith(design, `
    { ready: function() { return host.item !== null && focused() }, then: function() { run(["cp", "--", "${edited}", "${design.path}"]) } },
    { ready: function() { return !shell.running }, then: function() { host.revision++ } },
    { ready: function() { return host.item !== null && host.item.edited === true && host.readerIdle }, then: function() { seen.builds = host.builds } },`), [importFromCopy,
      ["LockHost.qml", "  function rebuildUser() {", "  property int builds: 0\n  readonly property bool readerIdle: userFile.exited && userFile.streamed && !userFile.pending\n  function rebuildUser() {\n    builds++"],
    ], { ...offline, tools: { ...offline.tools, ...countReads } });
    assert.equal(builds, 2);
    assert.equal(fs.readFileSync(reads, "utf8"), "read\nread\n");
  });

  for (const [label, name, source, expected] of [
    ["does not compile", "Broken.qml", unparsable, /Broken\.qml:2: .*nonsense/],
    ["is no lock design", "Plain.qml", "import QtQuick\nItem { }\n", /backgroundPath/],
  ])
    test(`a design of the user that ${label} gives way to Classic, which takes the password`, async () => {
      const { error, ...rest } = await runProbe(lockedWith(write(name, source), twoTries), [], offline);
      assert.match(error, expected);
      assert.deepEqual(rest, { shown: "Classic", ...bothTries });
    });

  for (const [label, make] of [
    ["is gone", () => ({ id: "my-design", path: path.join(dir, "Gone.qml") })],
    ["is too large", () => write("Large.qml", `//${"x".repeat(1048576)}`)],
    ["is a pipe", () => {
      const file = path.join(dir, "Pipe.qml");
      assert.equal(spawnSync("mkfifo", [file]).status, 0);
      return { id: "my-design", path: file };
    }],
  ])
    test(`a design of the user whose file ${label} leaves a field that takes the password without a click`, async () => {
      const { error, ...rest } = await runProbe(lockedWith(make(), twoTries), [], offline);
      assert.match(error, /^Cannot read /);
      assert.deepEqual(rest, { shown: "emergency", ...bothTries });
    });

  test("a built-in design that does not load gives way to Classic", async () => {
    const { error, ...rest } = await runProbe(lockedWith({ id: "zen" }, twoTries), [["designs/Zen.qml", "DesignBase {", "Nonsense {"]], offline);
    assert.match(error, /Zen\.qml:.*Nonsense/);
    assert.deepEqual(rest, { shown: "Classic", ...bothTries });
  });

  test("when Classic does not load either, the bare field takes the password, and takes the keys back when it loses them", async () => {
    const { shown, taken, submitted } = await runProbe(lockedWith({ id: "zen" }, `${twoTries}
    { ready: focused, then: function() { host.passwordText = ""; elsewhere.forceActiveFocus(); seen.taken = !focused() } },
    { ready: focused, then: function() { type("d"); enter() } },`), [
      ["designs/Zen.qml", "DesignBase {", "Nonsense {"],
      ["designs/Classic.qml", "DesignBase {", "Nonsense {"],
    ], offline);
    assert.deepEqual({ shown, taken, submitted }, { shown: "emergency", taken: true, submitted: ["ab", "c", "d"] });
  });

  test("a design that breaks while the screen is locked keeps the typed text, and comes back when it is repaired", async () => {
    const design = write("Edited.qml", template);
    const broken = write("Edited.broken", unparsable).path;
    const good = write("Edited.good", template).path;
    const swap = (from) => `run(["bash", "-c", 'cp -- "$1" "$2.new" && mv -- "$2.new" "$2"', "swap", "${from}", "${design.path}"])`;
    const result = await runProbe(lockedWith(design, `
    { ready: function() { return host.item !== null && focused() }, then: function() { seen.first = shown(); type("a"); ${swap(broken)} } },
    { ready: function() { return !shell.running }, then: function() { host.revision++ } },
    { ready: function() { return host.loadError.length > 0 && host.item !== null && focused() }, then: function() { seen.broken = shown(); type("b"); ${swap(good)} } },
    { ready: function() { return !shell.running }, then: function() { host.revision++ } },
    { ready: function() { return host.loadError.length === 0 && focused() }, then: function() { seen.repaired = shown(); type("c"); enter() } },`), [importFromCopy], offline);
    assert.deepEqual(result, { first: "Edited", broken: "Classic", repaired: "Edited", submitted: ["abc"] });
  });
});
