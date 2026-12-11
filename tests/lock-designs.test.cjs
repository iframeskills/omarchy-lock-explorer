const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const { quickshellSkip, runProbe, themedCommons } = require("./quickshell-probe.cjs");

const tapLimitMs = 100;
const shards = 4;
const rounds = 3;
const refuse = "#!/bin/sh\nexit 1\n";
const offline = { commons: themedCommons, tools: { curl: refuse, ttfx: refuse } };

const locked = (body) => `import QtQuick
import QtTest
import Quickshell
import "Designs.js" as Designs
Item {
  id: top
  property var submitted: []
  TestEvent { id: input }
  function key(k) { input.keyClick(k, Qt.NoModifier, -1) }
  function type(text) { for (var i = 0; i < text.length; i++) input.keyClickChar(text[i], Qt.NoModifier, -1) }
  FloatingWindow {
    visible: true
    implicitWidth: 1920
    implicitHeight: 1080
    LockHost {
      id: host
      anchors.fill: parent
      loadBackground: false
      onPasswordTextEdited: function(password) { passwordText = password }
      onSubmitPassword: function(password) { top.submitted.push(password) }
    }
  }
${body}
}
`;

const passwordProbe = (shard) => locked(`
  readonly property var clips: ["storm", "eyes", "river"]
  property var queue: Designs.DESIGNS.map(function(d) { return d.id })
    .filter(function(id, at) { return clips.indexOf(id) < 0 && at % ${shards} === ${shard} })
  property var results: []
  property int framesLeft: 0
  property double pressedAt: 0
  property int keyMs: 0
  property int tries: 0
  function next() {
    if (queue.length === 0) {
      console.warn("RESULT " + JSON.stringify({ designs: results }))
      return
    }
    submitted = []
    host.failureMessage = ""
    host.passwordText = ""
    host.designId = queue[0]
    tries = 0
    focused.start()
  }
  function finish() {
    type("Z1")
    key(Qt.Key_Return)
    host.failureMessage = "Wrong password"
    host.passwordText = ""
    type("b")
    results.push({ id: queue.shift(), submitted: submitted, retyped: host.passwordText, error: host.loadError, keyMs: keyMs })
    pause.start()
  }
  Connections {
    target: host.Window.window
    function onFrameSwapped() {
      if (top.framesLeft === 0) return
      if (--top.framesLeft > 0) { host.Window.window.update(); return }
      top.keyMs = Date.now() - top.pressedAt
      rest.start()
    }
  }
  Timer { id: pause; interval: 1; running: true; onTriggered: top.next() }
  Timer { id: rest; interval: 1; onTriggered: top.finish() }
  Timer {
    id: focused
    interval: 5; repeat: true
    onTriggered: {
      host.forcePasswordFocus()
      var field = host.item ? host.item.inputItem : null
      if (!(field && field.activeFocus) && ++top.tries < 200) return
      stop()
      top.pressedAt = Date.now()
      top.type("a")
      top.framesLeft = 2
      host.Window.window.update()
    }
  }`);

const cobwebProbe = locked(`
  property var paints: []
  property var phases: ({})
  property var pending: []
  property var design: null
  function canvases(item, out) {
    if (typeof item.requestPaint === "function") out.push(item)
    for (var i = 0; i < item.children.length; i++) canvases(item.children[i], out)
    return out
  }
  function watch(canvas, at) { canvas.painted.connect(function() { top.paints[at].count++; top.paints[at].shake = top.design.shake }) }
  function clear() { paints.forEach(function(paint) { paint.count = 0 }) }
  function snapshot() { return paints.map(function(paint) { return { count: paint.count, area: paint.canvas.width * paint.canvas.height, shake: paint.shake } }) }
  function busiest() { return Math.max.apply(null, paints.map(function(paint) { return paint.count })) }
  Component.onCompleted: {
    host.designId = "cobweb"
    design = host.item
    var all = canvases(design, [])
    paints = all.map(function(canvas) { return { canvas: canvas, count: 0, shake: -1 } })
    all.forEach(watch)
    pending = [
      { ready: function() { return paints.every(function(paint) { return paint.count > 0 }) && busiest() >= 5 },
        then: function() { phases.firstPaint = true; clear() } },
      { ready: function() { return busiest() >= 10 },
        then: function() { phases.still = snapshot(); host.forcePasswordFocus(); type("ab"); phases.descent = design.descent; host.failureMessage = "Wrong password"; phases.scared = design.descent; clear() } },
      { ready: function() { return busiest() >= 5 },
        then: function() { phases.shaken = snapshot(); design.shake = 0.01 } },
      { ready: function() { return design.shake === 0 && paints.every(function(paint) { return paint.shake <= 0 }) },
        then: function() { phases.settled = snapshot(); clear() } },
      { ready: function() { return busiest() >= 5 }, then: function() { phases.after = snapshot(); phases.screen = host.width * host.height } },
    ]
    poll.start()
  }
  property int tries: 0
  Timer {
    id: poll
    interval: 20; repeat: true
    onTriggered: {
      if (!top.pending[0].ready() && ++top.tries < 1000) return
      stop()
      top.pending.shift().then()
      if (top.pending.length > 0) start()
      else console.warn("RESULT " + JSON.stringify(top.phases))
    }
  }`);

describe("the lock designs", { concurrency: true, skip: quickshellSkip }, () => {
  test("every design takes a typed password, submits it with Enter, takes the next try, and shows a key within 100 ms", async () => {
    const round = async () => (await Promise.all(Array.from({ length: shards }, (_, shard) => runProbe(passwordProbe(shard), [], offline)))).flatMap((result) => result.designs);
    const results = await round();
    assert.ok(results.length >= 60, `only ${results.length} designs ran`);
    for (const { id, submitted, retyped, error } of results)
      assert.deepEqual({ id, submitted, retyped, error }, { id, submitted: ["aZ1"], retyped: "b", error: "" });
    let slow = results.filter(({ keyMs }) => keyMs >= tapLimitMs);
    for (let extra = 1; extra < rounds && slow.length > 0; extra++) {
      const again = await round();
      slow = slow.filter(({ id }) => again.find((result) => result.id === id).keyMs >= tapLimitMs);
    }
    assert.deepEqual(slow.map(({ id, keyMs }) => `${id} ${keyMs} ms`), []);
  });

  test("the cobweb paints only its dew and its spider again, and the whole web only while it shakes", async () => {
    const { firstPaint, still, descent, scared, shaken, settled, after, screen } = await runProbe(cobwebProbe, [], offline);
    assert.equal(firstPaint, true);
    const share = (phase) => phase.filter(({ count }) => count > 0).reduce((sum, { area }) => sum + area, 0) / screen;
    const baseline = (840 * 840 + 240 * 720) / (1920 * 1080);
    assert.ok(share(still) <= baseline * 1.05, `a tick paints ${share(still).toFixed(2)} of the screen, the limit is ${(baseline * 1.05).toFixed(2)}`);
    assert.equal(share(after), share(still), "the web must stand still again after a shake");
    assert.ok(share(shaken) > share(still), "a shake must move the web");
    assert.ok(settled.every(({ shake }) => shake <= 0), "the web must come to rest where it hung");
    assert.ok(Math.abs(descent - 0.28) < 0.01, `two keys lower the spider two steps, not to ${descent}`);
    assert.equal(scared, 1);
  });
});
