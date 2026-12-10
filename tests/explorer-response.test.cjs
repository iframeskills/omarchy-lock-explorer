const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const { offscreenWindow, quickshellSkip, runProbe } = require("./quickshell-probe.cjs");

const tapLimitMs = 100;
const usableLimitMs = 1000;
const rounds = 3;
const extraRounds = 3;

const themedCommons = {
  Style: `pragma Singleton
import QtQml
QtObject {
  property int gapsOut: 5
  property int cornerRadius: 0
  readonly property QtObject spacing: QtObject { property int panelPadding: 14 }
  readonly property QtObject font: QtObject {
    property int baseSize: 14; property int caption: 11; property int bodySmall: 12; property int body: 14; property int subtitle: 16
    property int title: 18; property int heading: 22; property int display: 32; property int displayLarge: 48
    property string family: "monospace"; property string menuFamily: "monospace"
  }
  function space(px) { return Math.round(px) }
}
`,
  Color: `pragma Singleton
import QtQuick
QtObject {
  property color background: "#202020"; property color foreground: "#eeeeee"; property color accent: "#80c080"
  property color muted: "#888888"; property color urgent: "#e06060"
  readonly property QtObject menu: QtObject {
    property color background: "#202020"; property color text: "#eeeeee"; property color border: "#80c080"; property color scrim: "#80000000"
  }
  readonly property QtObject lock: QtObject {
    property color background: "#202020"; property color text: "#eeeeee"; property color borderActive: "#80c080"; property color borderError: "#e06060"
    property color placeholder: "#888888"; property color selection: "#446644"; property color textError: "#e06060"
  }
}
`,
  Border: `pragma Singleton
import QtQml
QtObject {
  function surfaceSpec() { return null }
  function widths() { return { left: 2, right: 2, top: 2, bottom: 2 } }
}
`,
};

const offscreenExplorer = [
  ...offscreenWindow("Explorer.qml"),
  ...offscreenWindow("ExplorerWindow.qml"),
  ["ExplorerWindow.qml", "  id: panel\n", "  id: panel\n  implicitWidth: 1920\n  implicitHeight: 1080\n"],
  ["Explorer.qml", "    interval: 40\n", "    interval: 5\n"],
];

const refuse = "#!/bin/sh\nexit 1\n";
const acceptOnly = (id) => `#!/bin/sh\n[ "$*" = "lock setDesign ${id}" ] && echo ok\n`;

const explorerProbe = (steps) => `import QtQuick
import QtTest
Item {
  id: top
  readonly property double startedAt: Date.now()
  property var results: []
  property var queue: []
  property var step: null
  property double actedAt: 0
  property int framesLeft: 0
  property int upAfterPress: 0
  readonly property var win: ex.card.Window.window
  Explorer { id: ex }
  TestEvent { id: input }

  function key(k) { input.keyClick(k, Qt.NoModifier, -1) }
  function type(text) { for (var i = 0; i < text.length; i++) input.keyClickChar(text[i], Qt.NoModifier, -1) }
  function tap(item) { input.mouseClick(item, item.width / 2, item.height / 2, Qt.LeftButton, Qt.NoModifier, -1) }
  function card(index) { return ex.grid.itemAtIndex(index).children[0] }
  function textItem(item, text) {
    if (item.text === text) return item
    for (var i = 0; i < item.children.length; i++) {
      var found = textItem(item.children[i], text)
      if (found) return found
    }
    return null
  }

  function designsUp() {
    var up = 0
    for (var i = 1; i < ex.grid.count; i++) {
      var cell = ex.grid.itemAtIndex(i)
      if (cell && cell.designUp) up++
    }
    return up
  }

  function next() {
    if (queue.length === 0) {
      console.warn("RESULT " + JSON.stringify({ steps: results }))
      return
    }
    step = queue.shift()
    if (step.ready) waitReady.start()
    else act()
  }
  function act() {
    actedAt = step.name === "open" ? startedAt : Date.now()
    step.act()
    upAfterPress = designsUp()
    if (step.late) {
      lateCheck.start()
      return
    }
    framesLeft = 2
    win.update()
  }
  function done(ms) {
    results.push({ name: step.name, ms: ms, upAfterPress: upAfterPress, ok: step.check() })
    pause.start()
  }
  Connections {
    target: top.win
    function onFrameSwapped() {
      if (top.framesLeft === 0) return
      if (--top.framesLeft > 0) top.win.update()
      else top.done(Date.now() - top.actedAt)
    }
  }
  Timer { id: pause; interval: 1; onTriggered: top.next() }
  Timer {
    id: waitReady
    interval: 10; repeat: true
    property int tries: 0
    onTriggered: if (top.step.ready() || ++tries > 500) { stop(); tries = 0; top.act() }
  }
  Timer {
    id: lateCheck
    interval: 10; repeat: true
    property int tries: 0
    onTriggered: if (top.step.check() || ++tries > 500) { stop(); tries = 0; top.done(0) }
  }
  Component.onCompleted: {
    var last = function() { return ex.designs.length - 1 }
    queue = ${steps}
    next()
  }
}
`;

const open = `{ name: "open", act: function() { ex.open("{}") }, check: function() { return ex.opened && ex.grid.count > 20 && ex.grid.width > 900 } }`;
const previewsUp = `ready: function() { return ex.thumbSlots >= ex.columns * 5 }`;

const browse = `[${open},
  { name: "last design", ${previewsUp}, act: function() { key(Qt.Key_End) }, check: function() { return ex.selectedIndex === last() } },
  { name: "first design", ${previewsUp}, act: function() { key(Qt.Key_Home) }, check: function() { return ex.selectedIndex === 0 } },
  { name: "next design", act: function() { key(Qt.Key_Right) }, check: function() { return ex.selectedIndex === 1 } },
  { name: "next row", act: function() { key(Qt.Key_Down) }, check: function() { return ex.selectedIndex === 4 } },
  { name: "tap a card", act: function() { tap(card(2)) }, check: function() { return ex.selectedIndex === 2 } },
  { name: "full preview", act: function() { key(Qt.Key_Space) }, check: function() { return ex.fullPreview && !ex.card.visible } },
  { name: "next in full preview", act: function() { key(Qt.Key_Right) }, check: function() { return ex.fullPreview && ex.selectedIndex === 3 } },
  { name: "leave full preview", act: function() { key(Qt.Key_Escape) }, check: function() { return !ex.fullPreview && ex.card.visible } },
  { name: "search", act: function() { type("/") }, check: function() { return ex.searching } },
  { name: "search letter", act: function() { type("z") }, check: function() { return ex.searchText === "z" && ex.designs.length > 0 && ex.grid.count === ex.designs.length } },
  { name: "clear search", act: function() { key(Qt.Key_Escape) }, check: function() { return ex.searchText === "" && ex.grid.count > 20 } },
  { name: "leave search", act: function() { key(Qt.Key_Escape) }, check: function() { return ex.opened && !ex.searching } },
  { name: "tap a tab", act: function() { tap(textItem(ex.card, "ANIMATION")) }, check: function() { return ex.mainTab === "animation" && ex.designs[0].id === "aurora" } },
  { name: "last animation", ${previewsUp}, act: function() { key(Qt.Key_End) }, check: function() { return ex.selectedIndex === last() && ex.grid.contentY > 0 } },
  { name: "first animation", ${previewsUp}, act: function() { key(Qt.Key_Home) }, check: function() { return ex.selectedIndex === 0 && ex.grid.contentY <= 0 } },
  { name: "open settings", act: function() { key(Qt.Key_U) }, check: function() { return ex.mainTab === "settings" && !ex.grid.visible } },
  { name: "open boot", act: function() { tap(textItem(ex.card, "BOOT SCREEN")) }, check: function() { return ex.mainTab === "boot" } },
  { name: "back to the designs", act: function() { key(Qt.Key_Escape) }, check: function() { return ex.opened && ex.mainTab === "styling" } },
  { name: "show the keys", act: function() { type("?") }, check: function() { return ex.showingKeys } },
  { name: "hide the keys", act: function() { key(Qt.Key_Escape) }, check: function() { return ex.opened && !ex.showingKeys } },
]`;

const pick = (check) => `[${open},
  { name: "search", ready: function() { return !ex.revealTimer.running && ex.keyCatcher.activeFocus }, act: function() { type("/") }, check: function() { return ex.searching } },
  { name: "find", ready: function() { return ex.searchInput.activeFocus }, act: function() { type("editorial") }, check: function() { return ex.designs.length === 1 && ex.selectedDesign.id === "editorial" } },
  { name: "back to the grid", act: function() { key(Qt.Key_Return) }, check: function() { return ex.opened && !ex.searching } },
  { name: "use", ready: function() { return ex.keyCatcher.activeFocus }, late: true, act: function() { key(Qt.Key_Return) }, check: function() { return ${check} } },
]`;

function run(steps, omarchyShell = refuse) {
  return runProbe(explorerProbe(steps), offscreenExplorer,
    { commons: themedCommons, tools: { "omarchy-shell": omarchyShell, curl: refuse, "notify-send": refuse } });
}

function failedSteps(result) {
  return result.steps.filter((step) => !step.ok).map((step) => step.name);
}

describe("the explorer", { concurrency: true, skip: quickshellSkip }, () => {
  test("every tap and key shows its result within 100 ms, and the explorer opens within 1 s", async () => {
    const results = await Promise.all(Array.from({ length: rounds }, () => run(browse)));
    const limit = (name) => (name === "open" ? usableLimitMs : tapLimitMs);
    const slowInEveryRound = () => results[0].steps.map(({ name }, at) => [name, Math.min(...results.map((result) => result.steps[at].ms))])
      .filter(([name, ms]) => ms >= limit(name));
    for (let extra = 0; extra < extraRounds && slowInEveryRound().length > 0; extra++) results.push(await run(browse));
    for (const result of results) assert.deepEqual(failedSteps(result), []);
    assert.deepEqual(slowInEveryRound(), [], "these took too long in every round, in ms");
    const builtByJump = results.map((result) => result.steps.find((step) => step.name === "first animation").upAfterPress);
    assert.equal(Math.min(...builtByJump), 0, "a jump must draw the grid before it builds the lock designs of the new cards");
  });

  test("a design that is found by search and used with Enter becomes the lock design and closes the explorer", async () => {
    assert.deepEqual(failedSteps(await run(pick(`!ex.opened && ex.selectionError === ""`), acceptOnly("editorial"))), []);
  });

  test("a design that the shell refuses leaves the explorer open with an error", async () => {
    assert.deepEqual(failedSteps(await run(pick(`ex.opened && ex.selectionError.length > 0`), refuse)), []);
  });
});
