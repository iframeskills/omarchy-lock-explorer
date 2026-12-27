const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const { offscreenExplorer, quickshellSkip, runProbe, stepLimitMs, themedCommons } = require("./quickshell-probe.cjs");

const refuse = "#!/bin/sh\nexit 1\n";

function pagesProbe(steps) {
  return `import QtQuick
import QtTest
import Quickshell
import Quickshell.Io
import "Designer.js" as Layout
Item {
  id: top
  property var seen: ({})
  property var queue: []
  property double stepAt: Date.now()
  readonly property var layout: ({ id: "user:layout", path: layoutFile.path, designer: true })
  Explorer { id: ex }
  TestEvent { id: input }
  FileView { id: layoutFile; path: Quickshell.env("HOME") + "/layout.qml"; blockWrites: true; printErrors: false }
  function key(k) { input.keyClick(k, Qt.NoModifier, -1) }
  function built() { return { designer: !!ex.designerView, editor: !!ex.editorView, settings: !!ex.settingsFlick } }
  function canvasFocused() {
    for (var item = ex.card.Window.activeFocusItem; item; item = item.parent) if (item === ex.designerView) return true
    return false
  }
  function animated(item) {
    var count = item.animating === true ? 1 : 0
    for (var i = 0; i < item.children.length; i++) count += animated(item.children[i])
    return count
  }
  function previewsUp() {
    for (var i = 0; i < 6; i++) {
      var cell = ex.grid.itemAtIndex(i)
      if (!cell || !cell.designUp) return false
    }
    return true
  }
  function covered() {
    var cover = ex.designerView.parent.parent
    var at = cover.mapToItem(ex.card, 0, 0)
    return at.x === 0 && at.y === 0 && cover.width === ex.card.width && cover.height === ex.card.height && cover.radius === ex.card.radius
  }
  Timer {
    id: poll
    interval: 10; repeat: true
    onTriggered: {
      var step = top.queue[0]
      var waiting = step.until && !step.until()
      if (waiting && Date.now() - top.stepAt >= ${stepLimitMs}) { stop(); top.seen.stuck = top.queue.length; console.warn("RESULT " + JSON.stringify(top.seen)); return }
      if (waiting) return
      top.queue.shift()
      stop()
      step.run()
      top.stepAt = Date.now()
      if (top.queue.length > 0) return start()
      console.warn("RESULT " + JSON.stringify(top.seen))
    }
  }
  Component.onCompleted: {
    layoutFile.setText(Layout.generate(Layout.starterDoc("My Layout"), ex.pluginId))
    queue = ${steps}
    poll.start()
  }
}
`;
}

async function run(steps, { edits = [], commons = themedCommons } = {}) {
  return runProbe(pagesProbe(steps), [...offscreenExplorer, ...edits], { commons, tools: { "omarchy-shell": refuse, curl: refuse, "notify-send": refuse } });
}

describe("the designer and the settings pages", { concurrency: true, skip: quickshellSkip }, () => {
  test("the shell starts without them, and the open explorer builds them in the background", async () => {
    const seen = await run(`[
      { run: function() { seen.closed = built(); ex.open("{}"); seen.opened = built() } },
      { until: function() { return built().designer && built().editor && built().settings }, run: function() { seen.later = built(); seen.shown = ex.designing || ex.editing || !ex.gridTab; ex.dismiss(); seen.kept = built() } },
    ]`);
    const none = { designer: false, editor: false, settings: false };
    const all = { designer: true, editor: true, settings: true };
    assert.deepEqual(seen, { closed: none, opened: none, later: all, shown: false, kept: all });
  });

  test("the side panel builds them in the background too, so the full explorer that follows it has them", async () => {
    const seen = await run(`[
      { run: function() { ex.requestedView = "panel"; ex.open("{}") } },
      { until: function() { return built().designer && built().editor && built().settings }, run: function() { seen.side = ex.sideView; seen.built = built() } },
    ]`);
    assert.deepEqual(seen, { side: true, built: { designer: true, editor: true, settings: true } });
  });

  test("settings that are asked for at once are there at once and scroll with the keys", async () => {
    const seen = await run(`[
      { run: function() { ex.requestedTab = "settings"; ex.open("{}"); seen.atOnce = built().settings; seen.visible = ex.settingsPane.visible } },
      { until: function() { return !ex.revealTimer.running && ex.keyCatcher.activeFocus }, run: function() {
        seen.filled = ex.settingsFlick.width > 500 && ex.settingsFlick.height > 500 && ex.settingsColumn.width === ex.settingsFlick.width
        key(Qt.Key_End)
        seen.scrolled = ex.settingsFlick.contentY > 0
        ex.beginCustomDelay()
      } },
      { until: function() { return ex.customDelayInput.activeFocus }, run: function() { seen.typing = ex.customDelayInput.activeFocus } },
    ]`);
    assert.deepEqual(seen, { atOnce: true, visible: true, filled: true, scrolled: true, typing: true });
  });

  const openDesign = "ex.openDesigner(layout); seen.atOnce = built().designer";
  const openDesignWhen = (ready) => `{ run: function() { ex.open("{}") } }, { until: function() { return ${ready} }, run: function() { ${openDesign} } },`;
  for (const [when, opening] of [
    ["at once", `{ run: function() { ex.open("{}"); ${openDesign} } },`],
    ["during the background build", openDesignWhen("ex.pagesExpected")],
    ["after the background build", openDesignWhen("built().designer")],
  ])
    test(`a design that is opened ${when} shows its layout, takes the keys and closes with Escape`, async () => {
      const seen = await run(`[
        ${opening}
        { until: function() { return built().designer && ex.designerView.nodes.length > 0 && canvasFocused() }, run: function() {
          seen.nodes = ex.designerView.nodes.length > 0
          seen.error = ex.designerView.loadError
          seen.focused = canvasFocused()
          seen.filled = ex.designerView.width > 500 && ex.designerView.height > 500
          key(Qt.Key_Escape)
          seen.designing = ex.designing
          seen.open = ex.opened
        } },
        { until: function() { return ex.keyCatcher.activeFocus }, run: function() { seen.gridFocused = ex.keyCatcher.activeFocus } },
      ]`);
      if (when !== "during the background build") assert.equal(seen.atOnce, true);
      delete seen.atOnce;
      assert.deepEqual(seen, { nodes: true, error: "", focused: true, filled: true, designing: false, open: true, gridFocused: true });
    });

  const overPreviews = `[
    { run: function() { ex.open("{}"); ex.mainTab = "animation" } },
    { until: previewsUp, run: function() { seen.before = animated(ex.card) >= 7; ex.openDesigner(layout) } },
    { until: function() { return built().designer && canvasFocused() }, run: function() {
      seen.covered = covered()
      seen.behind = animated(ex.card)
      key(Qt.Key_Escape)
      seen.after = animated(ex.card) >= 7
    } },
  ]`;
  test("the previews rest while the designer covers them, and run again when it closes", async () => {
    assert.deepEqual(await run(overPreviews), { before: true, covered: true, behind: 0, after: true });
  });

  test("the hidden code editor holds no lock design", async () => {
    const seen = await run(`[
      { run: function() {
        seen.preview = function() { return ex.editorView.previewItem !== null }
        ex.open("{}")
      } },
      { until: function() { return built().editor }, run: function() { seen.hidden = seen.preview(); ex.openEditor(layout) } },
      { until: function() { return seen.preview() }, run: function() { seen.open = seen.preview(); ex.closeEditor(); seen.closed = seen.preview() } },
    ]`, { edits: [["Editor.qml", "  property bool dirty: false\n", "  property bool dirty: false\n  readonly property alias previewItem: preview.item\n"]] });
    assert.deepEqual(seen, { hidden: false, open: true, closed: false });
  });

  test("the previews keep running behind the designer of a theme with a see-through menu", async () => {
    const commons = { ...themedCommons, Color: themedCommons.Color.replace('menu: QtObject {\n    property color background: "#202020"', 'menu: QtObject {\n    property color background: "#80202020"') };
    assert.notEqual(commons.Color, themedCommons.Color);
    const seen = await run(overPreviews, { commons });
    assert.ok(seen.behind >= 7, `${seen.behind} previews run`);
  });

  test("a picture of a preview that came due behind the designer is taken after it closes", async () => {
    const edits = [["ExplorerGrid.qml", "id: grabTimer; interval: 1200;", "id: grabTimer; interval: 100;"], ["ExplorerGrid.qml", "id: regrabTimer; interval: 3500;", "id: regrabTimer; interval: 100;"]];
    const seen = await run(`[
      { run: function() { ex.open("{}") } },
      { until: function() { var cell = ex.grid.itemAtIndex(0); return cell && cell.designUp }, run: function() { ex.openDesigner(layout); seen.openedAt = Date.now() } },
      { until: function() { return Date.now() - seen.openedAt > 400 }, run: function() { seen.behind = ex.thumbFor(ex.designs[0].id).length > 0; delete seen.openedAt; key(Qt.Key_Escape) } },
      { until: function() { return ex.thumbFor(ex.designs[0].id).length > 0 }, run: function() { seen.after = ex.thumbFor(ex.designs[0].id).length > 0 } },
    ]`, { edits });
    assert.deepEqual(seen, { behind: false, after: true });
  });

  const quickPictures = [["id: grabTimer; interval: 1200;", "id: grabTimer; interval: 60;"], ["id: regrabTimer; interval: 3500;", "id: regrabTimer; interval: 60;"],
    ["id: settleTimer; interval: 6000;", "id: settleTimer; interval: 2000;"]].map(([from, to]) => ["ExplorerGrid.qml", from, to]);
  const scrolledGrid = `
    { run: function() {
      seen.cells = function() {
        var found = { shown: [], hidden: [] }
        for (var i = 0; i < ex.grid.count; i++) {
          var cell = ex.grid.itemAtIndex(i)
          if (!cell || !cell.inView) continue
          var top = cell.y - ex.grid.contentY
          found[top + ex.thumbHeight > 0 && top < ex.grid.height ? "shown" : "hidden"].push(cell)
        }
        return found
      }
      seen.running = function(cells) { return cells.filter(function(cell) { return animated(cell) > 0 }).length }
      seen.pictured = function(cells) { return cells.every(function(cell) { return ex.thumbFor(cell.modelData.id).length > 0 }) }
      ex.open("{}"); ex.mainTab = "animation"
    } },
    { until: function() { return !ex.revealTimer.running && ex.grid.count > 18 }, run: function() { seen.ran = {}; seen.scrollTo = 2.37 * ex.grid.cellHeight } },
    { until: function() { if (ex.grid.contentY !== seen.scrollTo) ex.grid.contentY = seen.scrollTo; var all = seen.cells(); all.hidden.forEach(function(cell) { if (animated(cell) > 0) seen.ran[cell.index] = true }); return all.shown.length >= 9 && all.hidden.length >= 3 && all.shown.concat(all.hidden).every(function(cell) { return cell.designUp }) },
      run: function() { var all = seen.cells(); delete seen.scrollTo; seen.hiddenRunAtFirst = all.hidden.every(function(cell) { return seen.ran[cell.index] }); delete seen.ran } },
    { until: function() { var all = seen.cells(); return seen.running(all.hidden) === 0 && seen.pictured(all.hidden) }, run: function() {
      var all = seen.cells()
      seen.hiddenRun = seen.running(all.hidden)
      seen.shownRun = seen.running(all.shown) === all.shown.length
      seen.hiddenPictured = seen.pictured(all.hidden)`;

  test("a preview outside the visible grid draws itself and its picture, then rests until it scrolls into view", async () => {
    const seen = await run(`[${scrolledGrid}
      var next = all.hidden[all.hidden.length - 1]
      ex.grid.contentY = next.y + ex.thumbHeight - ex.grid.height
      seen.runsWhenShown = animated(next) > 0
      ex.grid.contentY = next.y - ex.grid.height + 1
      seen.runsAtTheEdge = animated(next) > 0
      ex.grid.contentY = next.y - ex.grid.height
      seen.runsPastTheEdge = animated(next) > 0
    } }]`, { edits: quickPictures });
    assert.deepEqual(seen, { hiddenRunAtFirst: true, hiddenRun: 0, shownRun: true, hiddenPictured: true, runsWhenShown: true, runsAtTheEdge: true, runsPastTheEdge: false });
  });

  test("a resting preview takes a new picture when its old one no longer counts", async () => {
    const seen = await run(`[${scrolledGrid}
      seen.resting = all.hidden
      ex.thumbCache = ({})
      seen.runsAgain = seen.running(all.hidden) === all.hidden.length
    } },
    { until: function() { return seen.running(seen.resting) === 0 && seen.pictured(seen.resting) }, run: function() { seen.picturedAgain = seen.pictured(seen.resting); delete seen.resting } }]`, { edits: quickPictures });
    assert.equal(seen.runsAgain, true);
    assert.equal(seen.picturedAgain, true);
  });
});
