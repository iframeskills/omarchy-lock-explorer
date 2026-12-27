const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const { offscreenExplorer, quickshellSkip, runProbe, stepLimitMs, themedCommons } = require("./quickshell-probe.cjs");

const refuse = "#!/bin/sh\nexit 1\n";
const starred = "card ring orbit analog editorial storm eyes river ticket marquee meridian blueprint receipt metro ghosts cobweb panel core beacon forge login tracking".split(" ");

const listProbe = (view, steps) => `import QtQuick
import QtTest
import "Designs.js" as Designs
Item {
  id: rig
  property var seen: ({})
  property double stepAt: Date.now()
  property var list: null
  QtObject {
    id: lockService
    property int designsRevision: 0
    property string designId: "card"
    property string backgroundPath: ""
    property bool tourSeen: true
    property var favorites: ${JSON.stringify(starred)}
    property var userDesigns: []
  }
  Explorer { id: ex; service: lockService }
  TestEvent { id: input }
  function listIn(item) {
    if (item.maximumFlickVelocity === 3000 && item.count > 0) return item
    for (var i = 0; i < item.children.length; i++) { var found = listIn(item.children[i]); if (found) return found }
    return null
  }
  property bool revealed: false
  function afterTheLastReveal() { revealed = false; Qt.callLater(function() { revealed = true }) }
  function type(text) { input.keyClickChar(text, Qt.NoModifier, -1) }
  function wheel(delta) { input.mouseWheel(list, 50, 50, Qt.NoButton, Qt.NoModifier, 0, delta, -1); return list.contentY - list.originY }
  function end() { input.keyClick(Qt.Key_End, Qt.NoModifier, -1) }
  function own(name) { return [{ id: "my-own", name: name, description: "", tags: ["custom"], path: "file:///missing/Own.qml" }] }
  function rows() {
    var found = []
    for (var i = 0; i < list.count; i++) {
      var row = list.itemAtIndex(i)
      if (row && row.y + row.height > list.contentY + 8 && row.y < list.contentY + list.height - 8) found.push(row)
    }
    return found
  }
  function ids() { return rows().map(function(row) { return row.modelData.id }) }
  function allUp() { return rows().length > 0 && rows().every(function(row) { return row.designUp }) }
  function atTop() { return ids().join() === ex.designs.slice(0, rows().length).map(function(d) { return d.id }).join() }
  property var steps: [
    { ready: function() { return !ex.revealTimer.running && ex.keyCatcher.activeFocus }, then: function() { list = listIn(ex.${view === "full" ? "card" : "sidePanel"}) } },
${steps}
  ]
  Timer {
    interval: 10; repeat: true; running: true
    onTriggered: {
      var stuck = !rig.steps[0].ready()
      if (stuck && Date.now() - rig.stepAt < ${stepLimitMs}) return
      if (stuck) { rig.seen.stuck = rig.steps.length; rig.steps = [] }
      else { rig.steps.shift().then(); rig.stepAt = Date.now() }
      if (rig.steps.length > 0) return
      stop()
      console.warn("RESULT " + JSON.stringify(rig.seen))
    }
  }
  Component.onCompleted: { ex.requestedView = "${view}"; ex.open("{}") }
}
`;

const startPreviewsFast = ["SidePanel.qml", "    interval: 60\n", "    interval: 5\n"];
const recordEachBuild = [
  ["Designs.js", ".pragma library\n", ".pragma library\nvar built = []\n"],
  ["LockHost.qml", "onLoaded: host.attach(item)", "onLoaded: { host.attach(item); if (host.selectedId === undefined) Designs.built.push(host.designId) }"],
];
const run = (view, steps) => runProbe(listProbe(view, steps), [...offscreenExplorer, startPreviewsFast, ...recordEachBuild],
  { commons: themedCommons, tools: { "omarchy-shell": refuse, curl: refuse, "notify-send": refuse } });

describe("the previews in the list of designs", { concurrency: true, skip: quickshellSkip }, () => {
  for (const [view, name] of [["full", "full explorer"], ["panel", "side panel"]]) {
    test(`a search in the ${name} builds only the designs that were not on screen yet`, async () => {
      const letter = (text) => `
        { ready: function() { return allUp() }, then: function() { seen.before = ids(); Designs.built.length = 0; type("${text}") } },
        { ready: function() { return ex.searchText.endsWith("${text}") && allUp() }, then: function() {
          var before = seen.before
          delete seen.before
          seen.kept.push(ids().filter(function(id) { return before.indexOf(id) >= 0 }).length > 0)
          seen.again = seen.again.concat(Designs.built.filter(function(id) { return before.indexOf(id) >= 0 }))
          seen.built += Designs.built.length
        } },`;
      const seen = await run(view, `
        { ready: function() { return allUp() }, then: function() { seen = { kept: [], again: [], built: 0 }; ex.focusSearch() } },
        { ready: function() { return ex.searching && ex.${view === "full" ? "searchInput.activeFocus" : "card.Window.activeFocusItem !== ex.keyCatcher"} }, then: function() {} },
        ${["c", "l", "o"].map(letter).join("")}`);
      assert.deepEqual({ kept: seen.kept, again: seen.again, stuck: seen.stuck }, { kept: [true, true, true], again: [], stuck: undefined });
      assert.ok(seen.built > 0 && seen.built < 20, `${seen.built} builds for three letters`);
    });

    test(`each change of the list in the ${name} starts it at the top again, with every preview on screen and a wheel that scrolls from there`, async () => {
      const changes = [
        ["search", `ex.searchText = "e"`],
        ["search cleared", `ex.searchText = ""`],
        ["tab", `ex.mainTab = ex.mainTab === "styling" ? "favorites" : "styling"`],
        ["next tab", `ex.mainTab = "animation"`],
        ["favorites", `ex.mainTab = "favorites"`],
        ["last star removed", `lockService.favorites = lockService.favorites.slice(0, -1)`],
        ["first star removed", `lockService.favorites = lockService.favorites.slice(1)`],
        ["own design added", `ex.mainTab = "styling"; lockService.userDesigns = own("Own")`],
      ];
      const seen = await run(view, changes.map(([label, change]) => `
        { ready: function() { return rows().length > 0 }, then: function() { end() } },
        { ready: function() { return ex.selectedIndex === ex.designs.length - 1 && !atTop() }, then: afterTheLastReveal },
        { ready: function() { return revealed }, then: function() { ${change} } },
        { ready: function() { return atTop() && allUp() }, then: function() { 
          seen["${label}"] = [list.originY - list.contentY, wheel(-120)]
        } },`).join(""));
      const gapAboveTheFirstRow = view === "full" ? 4 : 0;
      assert.deepEqual(seen, Object.fromEntries(changes.map(([label]) => {
        const gap = label.startsWith("search") ? 0 : gapAboveTheFirstRow;
        return [label, [gap, 144 - gap]];
      })));
    });

    test(`a design that keeps its place in the ${name} shows its new name`, async () => {
      const names = `rows().filter(function(row) { return row.modelData.id === "my-own" }).map(function(row) { return row.modelData.name })`;
      const seen = await run(view, `
        { ready: function() { return allUp() }, then: function() { lockService.userDesigns = own("Old"); ex.searchText = "own" } },
        { ready: function() { return ${names}.length === 1 }, then: function() { seen.first = ${names}; lockService.userDesigns = own("New") } },
        { ready: function() { return ${names}[0] !== "Old" }, then: function() { seen.then = ${names} } },`);
      assert.deepEqual(seen, { first: ["Old"], then: ["New"] });
    });
  }
});
