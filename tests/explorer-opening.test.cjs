const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const { offscreenExplorer, quickshellSkip, runProbe, themedCommons } = require("./quickshell-probe.cjs");

const refuse = "#!/bin/sh\nexit 1\n";

const ownDesign = 'import QtQuick\nimport "../shell/app/designs"\n\nDesignBase {}\n';

const openingProbe = ({ design, view, favorites = [], tab = "", ready, result }) => `import QtQuick
import Quickshell
Item {
  id: rig
  property int tries: 0
  QtObject {
    id: lockService
    property int designsRevision: 0
    property string designId: "${design}"
    property string backgroundPath: ""
    property bool tourSeen: true
    property var favorites: ${JSON.stringify(favorites)}
    property var userDesigns: [{ id: "my-own", name: "Own", description: "", tags: ["custom"], path: "file://" + Quickshell.env("HOME") + "/Own.qml" }]
  }
  Explorer { id: ex; service: lockService }
  function cellsOnScreen() {
    var found = []
    for (var i = 0; i < ex.grid.count; i++) {
      var cell = ex.grid.itemAtIndex(i)
      if (cell && cell.onScreen) found.push(cell)
    }
    return found
  }
  function selectedOnScreen() {
    var cell = ex.grid.itemAtIndex(ex.selectedIndex)
    return !!cell && cell.onScreen
  }
  Timer {
    interval: 10; repeat: true; running: true
    onTriggered: {
      if (!(!ex.revealTimer.running && ex.keyCatcher.activeFocus && (${ready})) && ++rig.tries < 1200) return
      stop()
      console.warn("RESULT " + JSON.stringify(${result}))
    }
  }
  Component.onCompleted: { ex.requestedView = "${view}"; ex.requestedTab = "${tab}"; ex.open("{}") }
}
`;

const run = (options, edits = []) => runProbe(openingProbe(options), [...offscreenExplorer, ...edits],
  { commons: themedCommons, home: { "Own.qml": ownDesign }, tools: { "omarchy-shell": refuse, curl: refuse, "notify-send": refuse } });

const selection = (view) => ({
  view,
  ready: view === "full" ? "selectedOnScreen()" : "true",
  result: `{ tab: ex.mainTab, selected: ex.selectedDesign.id${view === "full" ? ", onScreen: selectedOnScreen()" : ""} }`,
});

describe("the explorer opens", { concurrency: true, skip: quickshellSkip }, () => {
  for (const [design, tab] of [["zen", "styling"], ["my-own", "styling"], ["analog", "animation"], ["ghosts", "seasonal"]]) {
    test(`in full on the ${tab} tab with ${design} selected when ${design} is in use`, async () => {
      assert.deepEqual(await run({ design, ...selection("full") }), { tab, selected: design, onScreen: true });
    });

    test(`as the side panel on the ${tab} tab with ${design} selected when ${design} is in use`, async () => {
      assert.deepEqual(await run({ design, ...selection("panel") }), { tab, selected: design });
    });
  }

  test("as the side panel on the favorites when the design in use has a star", async () => {
    assert.deepEqual(await run({ design: "analog", favorites: ["zen", "analog"], ...selection("panel") }), { tab: "favorites", selected: "analog" });
  });

  test("on a tab that was asked for, with its first design selected when the design in use is not there", async () => {
    assert.deepEqual(await run({ design: "analog", tab: "styling", ...selection("full") }), { tab: "styling", selected: "card", onScreen: true });
  });

  test("on the first styling when the design in use is in no tab", async () => {
    assert.deepEqual(await run({ design: "companion", ...selection("full") }), { tab: "styling", selected: "card", onScreen: true });
  });

  for (const [width, height] of [[1920, 1080], [2560, 1440], [3840, 2160], [1440, 2560]])
    test(`with a preview in every card on a screen of ${width} x ${height}`, async () => {
      const size = ["ExplorerWindow.qml", "implicitWidth: 1920\n  implicitHeight: 1080\n", `implicitWidth: ${width}\n  implicitHeight: ${height}\n`];
      const seen = await run({
        design: "card",
        view: "full",
        ready: "ex.grid.height > 0 && cellsOnScreen().length > 0 && cellsOnScreen().every(function(cell) { return cell.designUp })",
        result: `{ height: ex.panel.height, empty: cellsOnScreen().filter(function(cell) { return !cell.designUp }).map(function(cell) { return cell.index }) }`,
      }, [size]);
      assert.deepEqual(seen, { height, empty: [] });
    });
});
