const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const { offscreenExplorer, quickshellSkip, runProbe, stepLimitMs, themedCommons } = require("./quickshell-probe.cjs");

const refuse = "#!/bin/sh\nexit 1\n";

const ownDesign = 'import QtQuick\nimport "../shell/app/designs"\n\nDesignBase {}\n';

const openingProbe = ({ design, view, favorites = [], tab = "", keys = [], ready, result }) => `import QtQuick
import QtTest
import Quickshell
Item {
  id: rig
  property double since: Date.now()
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
  TestEvent { id: input }
  function where() { return ex.opened ? ex.mainTab + " " + ex.selectedDesign.id : "closed" }
  function press(keys) {
    return keys.map(function(key) { input.keyClick(Qt["Key_" + key], Qt.NoModifier, -1); return rig.where() })
  }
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
      var up = !ex.revealTimer.running && ex.keyCatcher.activeFocus && (${ready})
      if (!up && Date.now() - rig.since < ${stepLimitMs}) return
      stop()
      if (!up) { console.warn("RESULT " + JSON.stringify({ stuck: "the explorer never settled" })); return }
      var pressed = rig.press(${JSON.stringify(keys)})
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

  const afterKeys = (options) => run({ view: "full", ready: "true", result: "{ pressed: pressed }", ...options });

  for (const [design, tab] of [["zen", "styling"], ["analog", "animation"], ["seismograph", "animation"], ["ghosts", "seasonal"]]) {
    test(`and returns from Settings and Boot to ${design} on the ${tab} tab, where one Escape closes it`, async () => {
      const home = `${tab} ${design}`;
      const { pressed } = await afterKeys({ design, keys: ["U", "U", "B", "B", "U", "Escape", "B", "Escape", "Escape"] });
      assert.deepEqual(pressed.filter((_, i) => i % 2 === 1), [home, home, home, home]);
      assert.equal(pressed.at(-1), "closed");
    });
  }

  for (const tab of ["styling", "animation", "seasonal", "favorites"])
    test(`on the ${tab} tab, where one Escape closes it`, async () => {
      assert.deepEqual(await afterKeys({ design: "analog", favorites: ["zen"], tab, keys: ["Escape"] }), { pressed: ["closed"] });
    });

  for (const tab of ["settings", "boot"])
    test(`on the ${tab} page, where Escape goes to the design in use and then closes it`, async () => {
      assert.deepEqual(await afterKeys({ design: "analog", tab, keys: ["Escape", "Escape"] }), { pressed: ["animation analog", "closed"] });
    });

  for (const [page, open, back] of [["settings", "U", "U"], ["boot", "B", "B"], ["settings", "U", "Escape"], ["boot", "B", "Escape"]])
    test(`and goes to the design in use with ${open} then ${back}, also when another design was selected on another tab`, async () => {
      const { pressed } = await afterKeys({ design: "analog", tab: "styling", keys: ["End", open, back] });
      assert.match(pressed[0], /^styling /);
      assert.deepEqual(pressed.slice(1), [`${page} analog`, "animation analog"]);
    });

  for (const [design, tab] of [["zen", "styling"], ["analog", "animation"]])
    for (const [page, open] of [["settings", "U"], ["boot", "B"]])
      test(`as the side panel on a starred ${design}, and keeps it through ${page} and back`, async () => {
        const { pressed } = await afterKeys({ design, view: "panel", favorites: [design], keys: [open, "Escape"] });
        assert.deepEqual(pressed, [`${page} ${design}`, `${tab} ${design}`]);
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
