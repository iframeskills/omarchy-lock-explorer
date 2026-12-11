const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const { offscreenExplorer, quickshellSkip, runProbe, themedCommons } = require("./quickshell-probe.cjs");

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
  property int tries: 0
  readonly property var layout: ({ id: "user:layout", path: layoutFile.path, designer: true })
  Explorer { id: ex }
  TestEvent { id: input }
  FileView { id: layoutFile; path: Quickshell.env("HOME") + "/layout.qml"; blockWrites: true; printErrors: false }
  function key(k) { input.keyClick(k, Qt.NoModifier, -1) }
  function built() { return { designer: !!ex.designerView, settings: !!ex.settingsFlick } }
  function canvasFocused() {
    for (var item = ex.card.Window.activeFocusItem; item; item = item.parent) if (item === ex.designerView) return true
    return false
  }
  Timer {
    id: poll
    interval: 10; repeat: true
    onTriggered: {
      var step = top.queue[0]
      if (step.until && !step.until() && ++top.tries < 500) return
      top.tries = 0
      top.queue.shift()
      stop()
      step.run()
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

async function run(steps) {
  return runProbe(pagesProbe(steps), offscreenExplorer, { commons: themedCommons, tools: { "omarchy-shell": refuse, curl: refuse, "notify-send": refuse } });
}

describe("the designer and the settings pages", { concurrency: true, skip: quickshellSkip }, () => {
  test("the shell starts without them, and the open explorer builds them in the background", async () => {
    const seen = await run(`[
      { run: function() { seen.closed = built(); ex.open("{}"); seen.opened = built() } },
      { until: function() { return built().designer && built().settings }, run: function() { seen.later = built(); seen.shown = ex.designing || !ex.gridTab; ex.dismiss(); seen.kept = built() } },
    ]`);
    const none = { designer: false, settings: false };
    const both = { designer: true, settings: true };
    assert.deepEqual(seen, { closed: none, opened: none, later: both, shown: false, kept: both });
  });

  test("the side panel builds them in the background too, so the full explorer that follows it has them", async () => {
    const seen = await run(`[
      { run: function() { ex.requestedView = "panel"; ex.open("{}") } },
      { until: function() { return built().designer && built().settings }, run: function() { seen.side = ex.sideView; seen.built = built() } },
    ]`);
    assert.deepEqual(seen, { side: true, built: { designer: true, settings: true } });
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
});
