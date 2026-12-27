const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const { offscreenExplorer, quickshellSkip, runProbe, stepLimitMs, themedCommons } = require("./quickshell-probe.cjs");

const refuse = "#!/bin/sh\nexit 1\n";
const ownDesign = 'import QtQuick\nimport "../shell/app/designs"\n\nDesignBase { objectName: "own" }\n';

const previewsProbe = (steps) => `import QtQuick
import QtTest
import Quickshell
Item {
  id: rig
  property var seen: ({})
  property double stepAt: Date.now()
  property var hosts: ({})
  property var builds: ({ panel: 0, side: 0, full: 0 })
  QtObject {
    id: lockService
    property int designsRevision: 0
    property string designId: "card"
    property string backgroundPath: ""
    property bool tourSeen: true
    property var favorites: []
    property var userDesigns: [{ id: "my-own", name: "Own", description: "", tags: ["custom"], path: "file://" + Quickshell.env("HOME") + "/Own.qml" }]
  }
  Explorer { id: ex; service: lockService }
  TestEvent { id: input }
  function key(k) { input.keyClick(k, Qt.NoModifier, -1) }
  function within(item, ancestor) { for (var at = item; at; at = at.parent) if (at === ancestor) return true; return false }
  function watch(host) {
    var name = within(host, ex.sidePanel) ? "side" : (within(host, ex.card) ? "panel" : "full")
    hosts[name] = host
    host.itemChanged.connect(function() { if (host.item) builds[name]++ })
  }
  function designsIn(item) {
    var found = item.designId !== undefined && item.attach !== undefined ? [item] : []
    for (var i = 0; i < item.children.length; i++) found = found.concat(designsIn(item.children[i]))
    return found
  }
  function selected() { return ex.selectedDesign.id }
  function shows(name) { return hosts[name].ready && hosts[name].designId === selected() }
  function behind() { return Object.keys(hosts).filter(function(name) { return !shows(name) }).sort() }
  function rest() {
    Object.keys(hosts).forEach(function(name) {
      var timer = hosts[name].restTimer
      if (timer.running) { timer.stop(); timer.triggered() }
    })
  }
  function caughtUp() { rest(); return behind().length === 0 }
  function busy(ms) { for (var until = Date.now() + ms; Date.now() < until;) {} }
  function browse(keys, busyMs) {
    builds = { panel: 0, side: 0, full: 0 }
    keys.forEach(function(k) {
      var from = selected()
      key(k)
      if (busyMs && selected() !== from) busy(busyMs)
    })
    return Object.assign({}, builds)
  }
  readonly property bool settled: !ex.revealTimer.running && ex.keyCatcher.activeFocus
  property var steps: [
${steps}
  ]
  Timer {
    id: poll
    interval: 10; repeat: true
    onTriggered: {
      var stuck = !rig.steps[0].ready()
      if (stuck && Date.now() - rig.stepAt < ${stepLimitMs}) return
      stop()
      if (stuck) { rig.seen.stuck = rig.steps.length; rig.steps = [] }
      else { rig.steps.shift().then(); rig.stepAt = Date.now() }
      if (rig.steps.length > 0) return start()
      console.warn("RESULT " + JSON.stringify(rig.seen))
    }
  }
  Component.onCompleted: { var top = ex.card; while (top.parent) top = top.parent; designsIn(top).filter(function(host) { return host.selectedId !== undefined }).forEach(watch); poll.start() }
}
`;

// The user rests only when a step calls rest(), never by the clock: QtTest
// handles pending events after every key, and on a busy machine building the
// designs between two keys can outlast any rest, which then fires inside a step.
const restOnlyWhenAStepAsks = [
  ["SelectedLockHost.qml", "  dormant: true\n", "  dormant: true\n  property alias restTimer: rest\n"],
  ["SelectedLockHost.qml", "interval: 250\n", "interval: 3600000\n"],
];
const run = (steps) => runProbe(previewsProbe(steps), [...offscreenExplorer, ...restOnlyWhenAStepAsks],
  { commons: themedCommons, home: { "Own.qml": ownDesign }, tools: { "omarchy-shell": refuse, curl: refuse, "notify-send": refuse } });

const openAs = (view) => `
    { ready: function() { return Object.keys(hosts).length === 3 }, then: function() { ex.requestedView = "${view}"; ex.open("{}") } },
    { ready: function() { return settled && caughtUp() }, then: function() {`;
const keys = (key, count) => `[${Array(count).fill(`Qt.Key_${key}`).join(", ")}]`;

describe("the previews of the selected design", { concurrency: true, skip: quickshellSkip }, () => {
  for (const [view, key, shown, hidden] of [["full", "Right", "panel", ["full", "side"]], ["panel", "Down", "side", ["full", "panel"]]])
    test(`ten keys in the ${view === "full" ? "full explorer" : "side panel"} build ten designs, and the two hidden previews follow once after the last key`, async () => {
      const seen = await run(`${openAs(view)}
        seen.during = browse(${keys(key, 10)})
        seen.behind = behind()
      } },
      { ready: function() { return caughtUp() }, then: function() { seen.after = builds } },`);
      const during = { panel: 0, side: 0, full: 0, [shown]: 10 };
      assert.deepEqual(seen, { during, behind: hidden, after: { panel: 1, side: 1, full: 1, [shown]: 10 } });
    });

  for (const [view, shown, hidden] of [["full", "panel", ["full", "side"]], ["panel", "side", ["full", "panel"]]])
    test(`no preview builds a design before the first opening, and opening the ${view === "full" ? "full explorer" : "side panel"} builds the design in use once`, async () => {
      const seen = await run(`
        { ready: function() { return Object.keys(hosts).length === 3 }, then: function() {
          lockService.designId = "ring"
          ex.selectedIndex = 3
        } },
        { ready: function() { return true }, then: function() {
          rest()
          seen.closed = Object.keys(hosts).filter(function(name) { return hosts[name].ready })
          ex.requestedView = "${view}"
          ex.open("{}")
          seen.opened = Object.assign({}, builds)
          seen.showsActive = [selected(), shows("${shown}")]
          seen.behind = behind()
        } },
        { ready: function() { return settled && caughtUp() }, then: function() { seen.after = builds } },`);
      assert.deepEqual(seen, {
        closed: [], opened: { panel: 0, side: 0, full: 0, [shown]: 1 }, showsActive: ["ring", true], behind: hidden, after: { panel: 1, side: 1, full: 1 },
      });
    });

  for (const [pace, busyMs] of [["", 0], [", also when the shell is busy for over a second after each arrow key", 1100]])
    test(`the full preview shows the selected design at once when it opens straight after an arrow key, and keeps it when it closes${pace}`, async () => {
      const seen = await run(`${openAs("full")}
        seen.opened = browse([Qt.Key_Right, Qt.Key_Space], ${busyMs})
        seen.full = [ex.fullPreview, shows("full")]
        seen.moved = browse([Qt.Key_Right], ${busyMs})
        seen.next = shows("full")
        seen.closed = browse([Qt.Key_Escape], ${busyMs})
        seen.panel = [ex.fullPreview, shows("panel"), shows("full")]
      } },`);
      assert.deepEqual(seen, {
        opened: { panel: 1, side: 0, full: 1 }, full: [true, true],
        moved: { panel: 0, side: 0, full: 1 }, next: true,
        closed: { panel: 1, side: 0, full: 0 }, panel: [false, true, true],
      });
    });

  test("the side panel and the full explorer show the selected design at once when one replaces the other after an arrow key", async () => {
    const seen = await run(`${openAs("full")}
      browse([Qt.Key_Right, Qt.Key_O])
      seen.side = [ex.sideView, shows("side")]
    } },
    { ready: function() { return settled && caughtUp() }, then: function() {
      browse([Qt.Key_Down, Qt.Key_O])
      seen.full = [ex.sideView, shows("panel")]
    } },`);
    assert.deepEqual(seen, { side: [true, true], full: [false, true] });
  });

  test("every preview and the row in the side panel show a design of the user, and not a built-in one", async () => {
    const seen = await run(`${openAs("panel")}
      seen.drawn = function() {
        var row = designsIn(ex.sidePanel).filter(function(host) { return host.selectedId === undefined && host.designId === "my-own" })[0]
        return [hosts.panel, hosts.side, hosts.full, row].map(function(host) { return host && host.item ? host.item.objectName : "" })
      }
      ex.selectById("my-own")
      ex.sidePanel.reveal()
    } },
    { ready: function() { return caughtUp() && (seen.drawn().every(function(name) { return name === "own" })) }, then: function() {
      seen.shown = seen.drawn()
      delete seen.drawn
    } },`);
    assert.deepEqual(seen, { shown: ["own", "own", "own", "own"] });
  });
});
