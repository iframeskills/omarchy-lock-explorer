const assert = require("node:assert/strict");
const path = require("node:path");
const { describe, test } = require("node:test");
const { loadLibrary } = require("./js-library.cjs");
const { answerClock, offscreenExplorer, quickshellSkip, runProbe, stepLimitMs, themedCommons } = require("./quickshell-probe.cjs");

const root = path.join(__dirname, "..");
const D = loadLibrary(path.join(root, "Designer.js"));
const plain = (value) => JSON.parse(JSON.stringify(value));
const refuse = "#!/bin/sh\nexit 1\n";
const tapLimitMs = 100;

const designerProbe = (steps) => `import QtQuick
import QtTest
import Quickshell
import Quickshell.Io
import "Designer.js" as Layout
Item {
  id: rig
  property var seen: ({})
  property double stepAt: Date.now()
  readonly property var d: ex.designerView
  Explorer { id: ex }
  TestEvent { id: input }
${answerClock(tapLimitMs)}
  FileView { id: layoutFile; path: Quickshell.env("HOME") + "/layout.qml"; blockLoading: true; blockWrites: true; printErrors: false }
  function key(k, modifiers) { input.keyClick(k, modifiers || Qt.NoModifier, -1) }
  function type(text) { for (var i = 0; i < text.length; i++) input.keyClickChar(text[i], Qt.NoModifier, -1) }
  function tap(item) { input.mouseClick(item, item.width / 2, item.height / 2, Qt.LeftButton, Qt.NoModifier, -1) }
  function find(item, wanted) {
    if (wanted(item)) return item
    for (var i = 0; i < item.children.length; i++) {
      var found = item.children[i].visible ? find(item.children[i], wanted) : null
      if (found) return found
    }
    return null
  }
  function text(words) { return find(d, function(item) { return item.text === words }) }
  function saved() { layoutFile.reload(); layoutFile.waitForJob(); return Layout.parse(layoutFile.text()) }
  function kinds() { return d.nodes.map(function(node) { return node.kind }).join(" ") }
  function start() { seen.before = d.stage.plays; seen.at = Date.now() }
  function settled(plays) { return d.stage.plays - seen.before >= plays && Date.now() - seen.at > 100 }
  function canvasFocused() {
    for (var item = ex.card.Window.activeFocusItem; item; item = item.parent) if (item === d) return item !== null && ex.card.Window.activeFocusItem.echoMode === undefined
    return false
  }
  function drag(index, dx, dy) {
    var r = d.stage.rectOf(index)
    var at = d.stage.mapToItem(d, r.x + r.w / 2, r.y + r.h / 2)
    var scale = d.canvasScale
    input.mousePress(d, at.x, at.y, Qt.LeftButton, Qt.NoModifier, -1)
    for (var i = 1; i <= 4; i++) input.mouseMove(d, at.x + dx * scale * i / 4, at.y + dy * scale * i / 4, -1, Qt.LeftButton, Qt.NoModifier)
    input.mouseRelease(d, at.x + dx * scale, at.y + dy * scale, Qt.LeftButton, Qt.NoModifier, -1)
  }
  property var steps: [
    { ready: function() { return d && d.nodes.length > 0 && !ex.designerFocusTimer.running && canvasFocused() }, then: function() {} },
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
        rig.seen.stuck = rig.steps.length
        rig.steps = []
      } else {
        rig.steps.shift().then()
        rig.stepAt = Date.now()
      }
      if (rig.steps.length > 0) return start()
      console.warn("RESULT " + JSON.stringify(rig.seen))
    }
  }
  Component.onCompleted: {
    layoutFile.setText(Layout.generate(Layout.starterDoc("My Layout"), ex.pluginId))
    ex.open("{}")
    ex.openDesigner({ id: "user:layout", path: layoutFile.path, designer: true })
    poll.start()
  }
}
`;

const focusTimer = ["Explorer.qml", "  Timer {\n    id: designerFocusTimer\n", "  readonly property alias designerFocusTimer: designerFocusTimer\n  Timer {\n    id: designerFocusTimer\n"];
const run = (steps, edits = []) => runProbe(designerProbe(steps), [...offscreenExplorer, focusTimer, ...edits],
  { commons: themedCommons, tools: { "omarchy-shell": refuse, curl: refuse, "notify-send": refuse, ttfx: refuse } });
const always = "ready: function() { return true }";

describe("the visual designer", { concurrency: true, skip: quickshellSkip }, () => {
  test("the layout is read once and built once when it opens, and once more when it is opened again", async () => {
    const seen = await run(`
      { ${always}, then: function() {
        var doc = Layout.starterDoc("Edited elsewhere")
        layoutFile.setText(Layout.generate(doc, ex.pluginId))
        ex.openDesigner({ id: "user:layout", path: layoutFile.path, designer: true })
      } },
      { ready: function() { return d.docName === "Edited elsewhere" }, then: function() { seen.builds = d.builds } },`, [
      ["Designer.qml", "  function adopt(text) {", "  property int builds: 0\n  function adopt(text) {\n    builds++"],
    ]);
    assert.deepEqual(seen, { builds: 2 });
  });

  test("a piece that is added, moved and changed is in the saved file, and undo and redo walk through the steps", async () => {
    const seen = await run(`
      { ${always}, then: function() { tap(text("Text")) } },
      { ready: function() { return d.nodes.length === 6 && d.stage.rectOf(5).w > 0 }, then: function() {
        seen.added = kinds()
        seen.picked = d.primary.kind
        var fromY = d.primary.dy
        key(Qt.Key_Right); key(Qt.Key_Right); key(Qt.Key_Down, Qt.ShiftModifier)
        seen.nudged = [d.primary.dx, d.primary.dy - fromY]
        d.setProp("text", "Hello")
        key(Qt.Key_Z, Qt.ControlModifier)
        seen.undone = d.nodes[5].spec.text
        key(Qt.Key_Z, Qt.ControlModifier)
        seen.unmoved = d.nodes[5].dx
        key(Qt.Key_Y, Qt.ControlModifier); key(Qt.Key_Y, Qt.ControlModifier)
        seen.redone = [d.nodes[5].spec.text, d.nodes[5].dx]
        seen.unsaved = d.dirty && saved().nodes.length === 5
        key(Qt.Key_S, Qt.ControlModifier)
      } },
      { ready: function() { return !d.dirty }, then: function() { var doc = saved(); seen.saved = [doc.nodes.length, doc.nodes[5].spec.text, doc.nodes[5].dx] } },`);
    assert.deepEqual(seen, { added: "wallpaper clock date password status label", picked: "label", nudged: [2, 10], undone: "Locked", unmoved: 0,
      redone: ["Hello", 2], unsaved: true, saved: [6, "Hello", 2] });
  });

  test("a drag with the mouse moves the piece under it, and one undo puts it back", async () => {
    const seen = await run(`
      { ready: function() { return d.stage.rectOf(1).w > 0 }, then: function() {
        var before = d.stage.rectOf(1)
        drag(1, 300, -120)
        var after = d.stage.rectOf(1)
        seen.picked = d.primary.kind
        seen.moved = [Math.abs(after.x - before.x - 300) <= 10, Math.abs(after.y - before.y + 120) <= 10]
        seen.guides = d.guides.length
        seen.others = d.nodes[2].dx
        key(Qt.Key_Z, Qt.ControlModifier)
        seen.back = [d.nodes[1].dx, d.nodes[1].dy]
      } },`);
    assert.deepEqual(seen, { picked: "clock", moved: [true, true], guides: 0, others: 0, back: [0, -170] });
  });

  test("unsaved changes need a second Escape, and nothing of them reaches the file", async () => {
    const seen = await run(`
      { ${always}, then: function() {
        d.select(["n2"])
        key(Qt.Key_Delete)
        seen.left = kinds()
        key(Qt.Key_Escape)
        seen.warned = ex.designing && d.confirmDiscard
        key(Qt.Key_Escape)
        seen.closed = !ex.designing
        seen.file = saved().nodes.length
      } },`);
    assert.deepEqual(seen, { left: "wallpaper date password status", warned: true, closed: true, file: 5 });
  });

  const drawing = `
    { ${always}, then: function() {
      seen.area = function() { return find(d, function(item) { return item.cellAt !== undefined }) }
      seen.cell = function(r, c) {
        var area = seen.area()
        input.mousePress(area, (c + 0.5) * area.width / d.artCols, (r + 0.5) * area.height / d.artRows, Qt.LeftButton, Qt.NoModifier, -1)
        return area
      }
      d.addNode("ttfx", 900, 400)`;

  test("a drawing takes a stroke of the mouse, Enter keeps it and Escape drops it", async () => {
    const seen = await run(`${drawing}
      d.setProp("art", "\\u2588")
      d.openArtEditor("art", "\\u2588")
    } },
    { ready: function() { var area = seen.area(); return area && area.width > 0 }, then: function() {
      var area = seen.cell(1, 0)
      input.mouseMove(area, 1.5 * area.width / d.artCols, 1.5 * area.height / d.artRows, -1, Qt.LeftButton, Qt.NoModifier)
      input.mouseRelease(area, 1.5 * area.width / d.artCols, 1.5 * area.height / d.artRows, Qt.LeftButton, Qt.NoModifier, -1)
      key(Qt.Key_Return)
            seen.kept = d.primary.spec.art
      d.openArtEditor("art", d.primary.spec.art)
    } },
    { ready: function() { return seen.area() !== null }, then: function() {
      d.artFill(true)
      key(Qt.Key_Escape)
      seen.dropped = [d.artEditing, d.primary.spec.art, ex.designing]
    } },`);
    const art = "█\n██";
    assert.deepEqual(seen, { kept: art, dropped: [false, art, true] });
  });

  test("a resize of a large drawing builds only the new cells, a stroke checks one row, and each answers within 100 ms", async (t) => {
    const seen = await run(`${drawing}
      var line = "\\u2588".repeat(92), lines = []
      for (var i = 0; i < 46; i++) lines.push(line)
      d.openArtEditor("art", lines.join("\\n"))
    } },
    { ready: function() { var area = seen.area(); return area && area.width > 0 }, then: function() {
      function fresh(item, mark) {
        var count = item.objectName === "known" ? 0 : 1
        if (mark) item.objectName = "known"
        for (var i = 0; i < item.children.length; i++) count += fresh(item.children[i], mark)
        return count
      }
      var cells = seen.area().parent
      seen.all = fresh(cells, true)
      tap(text("Wider"))
      seen.wider = [d.artCols, d.artRows, fresh(cells, true)]
      tap(text("Taller"))
      seen.taller = [d.artCols, d.artRows, fresh(cells, true)]
      tap(text("Shorter")); tap(text("Narrower"))
      seen.smaller = [d.artCols, d.artRows, fresh(cells, true)]
      d.artChecks.length = 0
      d.artSet(3, 5, false)
      seen.checks = d.artChecks.length
    } },
    answerStep("resize", function(i) { d.artResize(i % 2 ? -4 : 4, i % 2 ? -2 : 2) }),
    answerStep("invert", function() { d.artInvert() }),
    answerStep("stroke", function(i) { d.artSet(9, i, !d.artGrid[9][i]) }),
    { ready: function() { return true }, then: function() { seen.ms = answers; seen.tries = tried } },`, [
      ["Designer.qml", "  property var artGrid: []\n", "  property var artGrid: []\n  property var artChecks: []\n"],
      ["DesignerArtEditor.qml", "color: artRow.line &&", "color: designer.artChecks.push(0) && artRow.line &&"],
    ]);
    const { all, wider, taller, smaller, checks, ms, tries } = seen;
    const atMost = (count, baseline) => assert.ok(count <= baseline * 1.05, `${count} is more than 5% above ${baseline}`);
    assert.ok(all > 92 * 46);
    assert.deepEqual([wider.slice(0, 2), taller.slice(0, 2), smaller], [[96, 46], [96, 48], [92, 46, 0]]);
    atMost(wider[2], 4 * 46);
    atMost(taller[2], 2 * 96 + 2 * 2);
    atMost(checks, 92);
    t.diagnostic(`fastest answers ${JSON.stringify(ms)} ms after ${JSON.stringify(tries)} tries`);
    for (const name of ["resize", "invert", "stroke"]) assert.ok(ms[name] >= 0 && ms[name] < tapLimitMs, `the ${name} took ${ms[name]} ms at best of ${tries[name]} tries`);
  });
});

const countedPieces = [
  ["DesignerStage.qml", "  property var nodes: []\n", "  property var nodes: []\n  property int builds: 0\n  property int plays: 0\n  readonly property alias pieces: repeater\n"],
  ["DesignerStage.qml", "    delegate: DesignerNode {\n", "    delegate: DesignerNode {\n      Component.onCompleted: board.builds++\n"],
];

describe("the pieces on the canvas of the visual designer", { concurrency: true, skip: quickshellSkip }, () => {
  const edits = [
    ["add a piece", "d.addNode('label', 900, 400)", 1],
    ["add a background", "d.addNode('color', 0, 0)", 1],
    ["duplicate two", "d.select(['n2', 'n5']); d.duplicateSelected()", 2],
    ["to the front", "d.select(['n3']); d.restack(2)", 0],
    ["one down", "d.select(['n4']); d.restack(-1)", 0],
    ["to the back", "d.select(['n6', 'n7']); d.restack(-2)", 0],
    ["remove two", "d.select(['n2', 'n9']); d.removeSelected()", 0],
    ["undo the removal", "d.undo()", 2],
    ["undo the restack", "d.undo()", 0],
    ["redo the restack", "d.redo()", 0],
    ["change a text", "d.select(['n1']); d.setProp('text', 'Changed'); d.setGeometry('dx', 77); d.setAnchor('topLeft')", 0],
    ["undo the anchor", "d.undo()", 0],
    ["undo the place", "d.undo()", 0],
    ["undo the text", "d.undo()", 0],
    ["redo the text", "d.redo()", 0],
  ];

  test("a step builds only the pieces that are new, and the canvas is the same as one that is built from the file", async () => {
    const seen = await run(`
      { ${always}, then: function() {
        var doc = Layout.emptyDoc("Many pieces")
        var kinds = ["label", "clock", "panel", "line", "month"]
        for (var i = 0; i < 15; i++) {
          var node = Layout.newNode(kinds[i % kinds.length], Layout.nextId(doc))
          node.dx = i * 9
          doc.nodes.push(node)
        }
        d.adopt(Layout.generate(doc, ex.pluginId))
        seen.canvas = function() {
          var order = []
          for (var i = 0; i < d.stage.pieces.count; i++) order.push(d.stage.pieces.itemAt(i))
          var drawn = d.stage.pieces.parent.children
          var onTop = []
          for (var c = 0; c < drawn.length; c++) if (order.indexOf(drawn[c]) !== -1) onTop.push(order.indexOf(drawn[c]))
          return JSON.stringify([onTop, order.map(function(item, at) { return [item.node.nodeId, item.node.kind, item.node.spec, d.stage.rectOf(at)] })])
        }
        seen.built = []
        seen.different = []
        seen.docs = []
      } },
${edits.map(([name, act]) => `
      { ${always}, then: function() { seen.before = d.stage.builds; ${act}; seen.built.push(d.stage.builds - seen.before) } },
      { ${always}, then: function() { seen.kept = seen.canvas(); seen.docs.push(JSON.stringify(d.currentDoc())); seen.step = { undo: d.undoStack, redo: d.redoStack }
        d.adopt(Layout.generate(d.currentDoc(), ex.pluginId)) } },
      { ${always}, then: function() { if (seen.canvas() !== seen.kept) seen.different.push("${name}")
        d.undoStack = seen.step.undo; d.redoStack = seen.step.redo } },`).join("")}
      { ${always}, then: function() {
        var same = seen.docs.map(function(doc) { return seen.docs.indexOf(doc) })
        seen = { built: seen.built, different: seen.different, same: same, text: d.nodeById("n1").spec.text, pieces: d.nodes.length }
      } },`, countedPieces);
    assert.deepEqual(seen, { built: edits.map(([, , built]) => built), different: [], same: [0, 1, 2, 3, 4, 5, 6, 5, 4, 5, 10, 11, 12, 5, 12], text: "Changed", pieces: 19 });
  });

  test("a text effect still plays once after each step that adds, removes, restacks or undoes", async () => {
    const steps = [["d.addNode('label', 300, 300)", 1], ["d.restack(-2)", 1], ["d.removeSelected()", 1], ["d.undo()", 1],
      ["d.select(['n6']); d.removeSelected()", 1], ["d.undo()", 0]];
    const seen = await run(`
      { ${always}, then: function() { seen.plays = []; start(); d.addNode("ttfx", 900, 400) } },
${steps.map(([act, plays]) => `
      { ready: function() { return settled(${plays}) }, then: function() { seen.plays.push(d.stage.plays - seen.before); start(); ${act} } },`).join("")}
      { ready: function() { return settled(1) }, then: function() { seen.plays.push(d.stage.plays - seen.before) } },
      { ${always}, then: function() { seen = { plays: seen.plays } } },`, [...countedPieces,
      ["designs/TtfxText.qml", "    proc.running = true\n", "    proc.running = true\n    for (var up = parent; up; up = up.parent) if (up.plays !== undefined) { up.plays++; break }\n"]]);
    assert.deepEqual(seen, { plays: [1, 1, 1, 1, 1, 0, 1] });
  });
});

describe("the file of the visual designer", () => {
  const pluginId = "io.github.sirjul1337.lock-explorer";

  test("a layout with every piece comes back from its file as it was", () => {
    const doc = D.emptyDoc("Every piece");
    for (const kind of Object.keys(D.KINDS)) doc.nodes.push({ ...D.newNode(kind, D.nextId(doc)), anchor: "bottomRight", dx: -12, dy: -34 });
    assert.deepEqual(plain(D.parse(D.generate(doc, pluginId))), plain(doc));
  });

  test("a name or an id from a file cannot add code to the design", () => {
    const doc = D.starterDoc("x\nItem { } Item { }");
    doc.nodes[1].id = "n2; Item { }";
    doc.nodes[2].id = "n1";
    doc.nodes[3].kind = "unknown\" Item { }";
    doc.nodes[4].anchor = "nowhere";
    const source = D.generate(doc, pluginId);
    assert.equal(source.split("\n")[0], "// x Item { } Item { } — made with the lock screen designer.");
    assert.doesNotMatch(source, /^\s*Item/m);
    const ids = [...source.matchAll(/^ {4}id: (.*)$/gm)].map((match) => match[1]);
    assert.equal(ids.length, 4);
    assert.equal(new Set(ids).size, 4);
    for (const id of ids) assert.match(id, /^n[0-9]+$/);
    assert.match(source, /inputItem: fallbackInput/);
  });

  test("a file without a layout, or with a broken one, is refused", () => {
    for (const source of ["", "import QtQuick\nItem { }\n", `// ${D.MARKER}{"nodes":`, `// ${D.MARKER}{"nodes":5}`, `// ${D.MARKER}null`]) assert.equal(D.parse(source), null);
  });

  test("a new anchor keeps a piece where it is", () => {
    for (const from of D.ANCHORS)
      for (const to of D.ANCHORS) {
        const node = { anchor: from, dx: 14, dy: -22 };
        const at = [D.xFor(node, 200, 1920), D.yFor(node, 60, 1080)];
        D.reanchor(node, to, 200, 60, 1920, 1080);
        assert.deepEqual([node.anchor, D.xFor(node, 200, 1920), D.yFor(node, 60, 1080)], [to, ...at]);
      }
  });

  test("a saved component comes back with its pieces in the same places to each other", () => {
    const nodes = [D.newNode("panel", "n1"), D.newNode("label", "n2")];
    const rects = [{ x: 100, y: 200, w: 460, h: 300 }, { x: 150, y: 260, w: 80, h: 30 }];
    const made = D.instantiate(["n1", "n2"], D.makeComponent("Card", nodes, rects), 700, 400, 1920, 1080);
    assert.deepEqual(plain(made.map((node) => node.id)), ["n3", "n4"]);
    const at = made.map((node, i) => [D.xFor(node, rects[i].w, 1920), D.yFor(node, rects[i].h, 1080)]);
    assert.deepEqual(plain(at), [[700, 400], [750, 460]]);
  });
});
