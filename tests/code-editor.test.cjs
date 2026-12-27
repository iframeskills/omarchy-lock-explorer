const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const { answerClock, offscreenExplorer, quickshellSkip, runProbe, stepLimitMs, themedCommons } = require("./quickshell-probe.cjs");

const tapLimitMs = 100;
const refuse = "#!/bin/sh\nexit 1\n";
const design = (name, body = "") => `import QtQuick
import "../shell/app/designs"

DesignBase {
  id: lock
  objectName: "${name}"
  inputItem: field.input
  PasswordField { id: field; lock: lock }
${body}}
`;

const editorProbe = (steps) => `import QtQuick
import QtTest
import Quickshell
import Quickshell.Io
import "Count.js" as Count
Item {
  id: rig
  property var seen: ({})
  property double stepAt: Date.now()
  readonly property string home: Quickshell.env("HOME")
  readonly property var e: ex.editorView
  readonly property var code: ex.card.Window.activeFocusItem
  QtObject {
    id: lockService
    property int designsRevision: 0
    property string backgroundPath: ""
    property var userDesigns: ["One", "Two"].map(function(name) { return { id: "my-" + name.toLowerCase(), name: name, description: "", tags: ["custom"], path: "file://" + rig.home + "/" + name + ".qml" } })
    function reloadDesigns() { designsRevision += 1 }
  }
  Explorer { id: ex; service: lockService }
  TestEvent { id: input }
${answerClock(tapLimitMs)}
  Component { id: fileOf; FileView { blockLoading: true; blockWrites: true; printErrors: false } }
  property var files: ({})
  function file(name) { return files[name] || (files[name] = fileOf.createObject(rig, { path: home + "/" + name + ".qml" })) }
  function saved(name) { var f = file(name); f.reload(); f.waitForJob(); return f.text() }
  function key(k, modifiers) { input.keyClick(k, modifiers || Qt.NoModifier, -1) }
  function type(text) { for (var i = 0; i < text.length; i++) input.keyClickChar(text[i], Qt.NoModifier, -1) }
  function edit(index) { ex.openEditor(lockService.userDesigns[index]) }
  function typingIn() { return ex.editing && code !== null && code.tabText !== undefined }
  function shown(name) { return typingIn() && code.text.indexOf('"' + name + '"') > 0 && Count.of(name) > 0 }
  function find(item, wanted) {
    if (wanted(item)) return item
    for (var i = 0; i < item.children.length; i++) {
      var found = item.children[i].visible ? find(item.children[i], wanted) : null
      if (found) return found
    }
    return null
  }
  function says(start) { return find(e, function(item) { return item.text !== undefined && String(item.text).indexOf(start) === 0 && item.tabText === undefined }) !== null }
  property double quietSince: 0
  property string quietState: ""
  function quiet() {
    var state = lockService.designsRevision + " " + JSON.stringify(Count.built)
    if (state !== quietState) { quietState = state; quietSince = Date.now() }
    return Date.now() - quietSince > 150
  }
  property var steps: [
    { ready: function() { return !ex.revealTimer.running && ex.keyCatcher.activeFocus }, then: function() {} },
${steps}
  ]
  Timer {
    id: poll
    interval: 10; repeat: true
    onTriggered: {
      var stuck = !rig.steps[0].ready()
      if (stuck && Date.now() - rig.stepAt < ${stepLimitMs}) return
      stop()
      if (stuck) {
        rig.seen.stuck = { left: rig.steps.length, editing: ex.editing, typing: typingIn(), shownPath: e ? e.shownPath : null, unreadable: e ? e.unreadable : null, built: Count.built, revision: lockService.designsRevision }
        rig.steps = []
      } else {
        rig.steps.shift().then()
        rig.stepAt = Date.now()
      }
      if (rig.steps.length > 0) return start()
      console.warn("RESULT " + JSON.stringify(rig.seen))
    }
  }
  Component.onCompleted: { ex.open("{}"); poll.start() }
}
`;

const counter = `.pragma library
var built = {}
function add(name) { built[name] = of(name) + 1 }
function of(name) { return built[name] || 0 }
`;

const run = (steps, home = {}) => runProbe(editorProbe(steps), [
  ...offscreenExplorer,
  ["LockHost.qml", 'import "Designs.js" as Designs\n', 'import "Designs.js" as Designs\nimport "Count.js" as Count\n'],
  ["LockHost.qml", "  function attach(it) {", "  function attach(it) {\n    if (it.objectName) Count.add(it.objectName)"],
  ["Editor.qml", 'import "designs"\n', 'import "designs"\nimport "Count.js" as Count\n'],
  ["Editor.qml", "    onLoaded: {\n", '    onLoaded: {\n      Count.add("load")\n'],
], { commons: themedCommons, files: { "Count.js": counter }, home: { "One.qml": design("first"), "Two.qml": design("second"), ...home },
  tools: { "omarchy-shell": refuse, curl: refuse, "notify-send": refuse } });

const openOne = `
    { ready: function() { return e !== null }, then: function() { edit(0) } },
    { ready: function() { return shown("first") && quiet() }, then: function() {`;

describe("the code editor", { concurrency: true, skip: quickshellSkip }, () => {
  test("a design is built once when it opens, once for a save and once for a change from outside", async () => {
    const seen = await run(`${openOne}
      seen.opened = [Count.of("first"), lockService.designsRevision]
      type("//x")
      seen.unsaved = e.dirty && saved("One").indexOf("//x") === -1
      key(Qt.Key_S, Qt.ControlModifier)
    } },
    { ready: function() { return says("Saved ") && Count.of("first") >= 2 && quiet() }, then: function() {
      seen.saved = [Count.of("first"), lockService.designsRevision, saved("One") === code.text, code.text.indexOf("//x"), e.dirty]
      file("One").setText(saved("One").replace('"first"', '"outside"'))
    } },
    { ready: function() { return shown("outside") && quiet() }, then: function() {
      seen.outside = [Count.of("outside"), lockService.designsRevision, e.dirty]
      key(Qt.Key_Escape)
      seen.closed = [ex.editing, ex.opened]
    } },
    { ready: function() { return ex.keyCatcher.activeFocus && quiet() }, then: function() { seen.after = [Count.of("outside"), lockService.designsRevision] } },`);
    assert.deepEqual(seen, { opened: [1, 1], unsaved: true, saved: [2, 2, true, 0, false], outside: [1, 3, false], closed: [false, true], after: [1, 3] });
  });

  test("unsaved text needs a second Escape, is not in the file, and is gone when the design opens again", async () => {
    const seen = await run(`${openOne}
      type("draft")
      key(Qt.Key_Escape)
      seen.warned = [ex.editing, e.confirmDiscard, says("Unsaved changes.")]
      key(Qt.Key_Escape)
      seen.closed = [ex.editing, saved("One").indexOf("draft")]
      edit(1)
    } },
    { ready: function() { return shown("second") }, then: function() { ex.closeEditor(); edit(0) } },
    { ready: function() { return shown("first") }, then: function() { seen.again = [e.dirty, code.text === saved("One")] } },`);
    assert.deepEqual(seen, { warned: [true, true, true], closed: [false, -1], again: [false, true] });
  });

  test("a change from outside does not replace text that is not saved yet", async () => {
    const seen = await run(`${openOne}
      type("draft")
      seen.loadsBefore = Count.of("load")
      file("One").setText(saved("One").replace('"first"', '"outside"'))
    } },
    { ready: function() { return Count.of("load") > seen.loadsBefore && quiet() }, then: function() { delete seen.loadsBefore; seen.kept = [code.text.indexOf("draft"), e.dirty, lockService.designsRevision] } },`);
    assert.deepEqual(seen, { kept: [0, true, 1] });
  });

  test("a design with an error shows the error, and a repair takes it away", async () => {
    const seen = await run(`${openOne}
      type("broken ")
      key(Qt.Key_S, Qt.ControlModifier)
    } },
    { ready: function() { return says("One.qml:1:") }, then: function() {
      seen.file = saved("One").indexOf("broken ")
      for (var i = 0; i < 7; i++) key(Qt.Key_Backspace)
      key(Qt.Key_S, Qt.ControlModifier)
    } },
    { ready: function() { return !says("One.qml:1:") && says("Saved ") && Count.of("first") === 2 }, then: function() { seen.repaired = saved("One").indexOf("import QtQuick") } },`);
    assert.deepEqual(seen, { file: 0, repaired: 0 });
  });

  test("a file that cannot be read shows no text of another design, and a save leaves it as it is", async () => {
    const huge = `${design("second")}//${"x".repeat(1048576)}\n`;
    const seen = await run(`${openOne}
      ex.closeEditor()
      edit(1)
      e.save()
    } },
    { ready: function() { return typingIn() && says("Cannot read ") }, then: function() {
      seen.text = code.text
      type("x")
      key(Qt.Key_S, Qt.ControlModifier)
    } },
    { ready: function() { return quiet() }, then: function() { seen.kept = saved("Two").length } },`, { "Two.qml": huge });
    assert.deepEqual(seen, { text: "", kept: huge.length });
  });

  test("a key, a new line and a save in a design of 1000 lines each answer within 100 ms", async (t) => {
    const seen = await run(`${openOne}
      seen.lines = code.lineCount > 1000
    } },
    answerStep("key", function() { type("x") }),
    answerStep("new line", function() { key(Qt.Key_Return) }),
    answerStep("save", function() { key(Qt.Key_S, Qt.ControlModifier) }),
    { ready: function() { return true }, then: function() { seen.ms = answers; seen.tries = tried } },`, { "One.qml": design("first", "  // a line\n".repeat(1000)) });
    assert.equal(seen.lines, true);
    t.diagnostic(`fastest answers ${JSON.stringify(seen.ms)} ms after ${JSON.stringify(seen.tries)} tries`);
    for (const name of ["key", "new line", "save"]) assert.ok(seen.ms[name] >= 0 && seen.ms[name] < tapLimitMs, `the ${name} took ${seen.ms[name]} ms at best of ${seen.tries[name]} tries`);
  });
});
