const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const { quickshellSkip, runProbe, stepLimitMs, themedCommons } = require("./quickshell-probe.cjs");

const tapLimitMs = 100;
const shards = 4;
const rounds = 3;
const ghostPatches = (38 * 120 * 120) / (1920 * 1080);
const longestStroke = 19;
const tracePoints = 1075;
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
  property double since: Date.now()
  function next() {
    if (queue.length === 0) {
      console.warn("RESULT " + JSON.stringify({ designs: results }))
      return
    }
    submitted = []
    host.failureMessage = ""
    host.passwordText = ""
    host.designId = queue[0]
    since = Date.now()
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
      var up = !!(field && field.activeFocus)
      if (!up && Date.now() - top.since < ${stepLimitMs}) return
      stop()
      if (!up) { console.warn("RESULT " + JSON.stringify({ designs: results, stuck: queue[0] })); return }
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
  property double since: Date.now()
  Timer {
    id: poll
    interval: 20; repeat: true
    onTriggered: {
      var up = top.pending[0].ready()
      if (!up && Date.now() - top.since < ${stepLimitMs}) return
      stop()
      if (!up) { top.phases.stuck = top.pending.length; console.warn("RESULT " + JSON.stringify(top.phases)); return }
      top.pending.shift().then()
      top.since = Date.now()
      if (top.pending.length > 0) start()
      else console.warn("RESULT " + JSON.stringify(top.phases))
    }
  }`);

const ghostsProbe = locked(`
  property var paints: []
  property var phases: ({})
  property var pending: []
  property var design: null
  function canvases(item, out) {
    if (typeof item.requestPaint === "function") out.push(item)
    for (var i = 0; i < item.children.length; i++) canvases(item.children[i], out)
    return out
  }
  function watch(canvas, at) { canvas.painted.connect(function() { top.paints[at].count++ }) }
  function clear() { paints.forEach(function(paint) { paint.count = 0 }) }
  function area() { return paints.reduce(function(sum, paint) { return sum + (paint.count > 0 ? paint.canvas.width * paint.canvas.height : 0) }, 0) / (host.width * host.height) }
  function busiest() { return Math.max.apply(null, paints.map(function(paint) { return paint.count })) }
  function farthest() { return Math.max.apply(null, design.ghosts.map(function(g) { return Math.hypot(g.dx, g.dy) })) }
  Component.onCompleted: {
    host.designId = "ghosts"
    design = host.item
    var all = canvases(design, [])
    paints = all.map(function(canvas) { return { canvas: canvas, count: 0 } })
    all.forEach(watch)
    pending = [
      { ready: function() { return paints.every(function(paint) { return paint.count > 0 }) && busiest() >= 5 }, then: function() { phases.firstPaint = true; clear() } },
      { ready: function() { return busiest() >= 10 },
        then: function() { phases.still = area(); host.forcePasswordFocus(); type("a"); phases.noticed = design.ghosts.filter(function(g) { return g.bob > 0.5 }).length; host.failureMessage = "Wrong password"; clear() } },
      { ready: function() { return farthest() > 100 && busiest() >= 5 },
        then: function() { phases.fled = farthest() > 100; phases.scared = area(); design.ghosts.forEach(function(g) { g.vx = 0; g.vy = 0; g.dx = 2; g.dy = 2 }) } },
      { ready: function() { return farthest() < 1 }, then: function() { phases.home = farthest() < 1 } },
    ]
    poll.start()
  }
  property double since: Date.now()
  Timer {
    id: poll
    interval: 20; repeat: true
    onTriggered: {
      var up = top.pending[0].ready()
      if (!up && Date.now() - top.since < ${stepLimitMs}) return
      stop()
      if (!up) { top.phases.stuck = top.pending.length; console.warn("RESULT " + JSON.stringify(top.phases)); return }
      top.pending.shift().then()
      top.since = Date.now()
      if (top.pending.length > 0) start()
      else console.warn("RESULT " + JSON.stringify(top.phases))
    }
  }`);

const tightPatches = [
  ["designs/Ghosts.qml", /renderStrategy: Canvas\.Cooperative/g, "renderStrategy: Canvas.Immediate"],
  ["designs/Ghosts.qml", "Math.floor(at / 120) * 120", "Math.floor(at)"],
  ["designs/Ghosts.qml", "Math.ceil(at / 120) * 120", "Math.ceil(at)"],
];

const patchProbe = locked(`
  property var queue: [{ side: "left", phase: -Math.PI / 2, bob: 0 }, { side: "right", phase: Math.PI / 2, bob: 0 }, { side: "top", phase: Math.PI, bob: 1 }, { side: "bottom", phase: 0, bob: 0 }]
  property var seen: []
  property var ghosts: []
  function find(item) {
    if (typeof item.drift === "function") ghosts.push(item)
    for (var i = 0; i < item.children.length; i++) find(item.children[i])
  }
  function painted(canvas, x, y, w, h) {
    var data = canvas.getContext("2d").getImageData(x, y, w, h).data
    for (var i = 3; i < data.length; i += 4) if (data[i] > 0) return true
    return false
  }
  function look(ghost) {
    var canvas = ghost.children[1], w = canvas.width, h = canvas.height
    return { side: queue[0].side, whole: painted(canvas, 0, 0, w, h),
      cut: painted(canvas, 0, 0, w, 1) || painted(canvas, 0, h - 1, w, 1) || painted(canvas, 0, 0, 1, h) || painted(canvas, w - 1, 0, 1, h) }
  }
  Component.onCompleted: {
    host.screenAwake = false
    host.designId = "ghosts"
    find(host.item)
    pose.start()
  }
  Timer {
    id: pose
    interval: 100
    onTriggered: {
      top.ghosts.forEach(function(ghost) { ghost.spook.speed = 0; ghost.spook.phase = top.queue[0].phase; ghost.spook.bob = top.queue[0].bob; ghost.drift() })
      check.start()
    }
  }
  Timer {
    id: check
    interval: 200
    onTriggered: {
      top.seen = top.seen.concat(top.ghosts.map(top.look))
      top.queue.shift()
      if (top.queue.length > 0) pose.start()
      else console.warn("RESULT " + JSON.stringify({ seen: top.seen }))
    }
  }`);

const countedTrace = [
  ["designs/Seismograph.qml", 'getContext("2d")', `new Proxy(getContext("2d"), {
    get: function(ctx, name) {
      if (typeof ctx[name] !== "function") return ctx[name]
      return function() {
        if (name === "beginPath") lock.points = 0
        if (name === "lineTo") lock.points++
        if (name === "stroke") { lock.longest = Math.max(lock.longest, lock.points); lock.drawn += lock.points }
        return ctx[name].apply(ctx, arguments)
      }
    },
    set: function(ctx, name, value) { ctx[name] = value; return true }
  })`],
  ["designs/Seismograph.qml", "property real elapsed: 0\n", "property real elapsed: 0\n  property int points: 0\n  property int longest: 0\n  property int drawn: 0\n"],
];

const traceProbe = locked(`
  property var phases: ({})
  property var pending: []
  property int paints: 0
  property var design: null
  function find(item) {
    if (typeof item.requestPaint === "function") return item
    for (var i = 0; i < item.children.length; i++) { var found = find(item.children[i]); if (found) return found }
    return null
  }
  function clear() { paints = 0; design.longest = 0; design.drawn = 0 }
  function strokes() { return { longest: design.longest, drawn: design.drawn / paints } }
  Component.onCompleted: {
    host.designId = "seismograph"
    design = host.item
    find(design).painted.connect(function() { top.paints++ })
    pending = [
      { ready: function() { return paints >= 3 }, then: function() { phases.firstPaint = paints >= 3; clear() } },
      { ready: function() { return paints >= 3 },
        then: function() { phases.quiet = strokes(); host.forcePasswordFocus(); type("ab"); phases.events = design.packets.length; host.failureMessage = "Wrong password"; phases.quake = design.quake; clear() } },
      { ready: function() { return paints >= 10 },
        then: function() { phases.shaken = strokes(); phases.swing = Math.max.apply(null, design.samples.map(Math.abs)); design.quake = 0.01; design.packets.forEach(function(event) { event.decay = 100 }) } },
      { ready: function() { return design.quake === 0 && design.packets.length === 0 }, then: function() { phases.settled = design.quake === 0 && design.packets.length === 0 } },
    ]
    poll.start()
  }
  property double since: Date.now()
  Timer {
    id: poll
    interval: 20; repeat: true
    onTriggered: {
      var up = top.pending[0].ready()
      if (!up && Date.now() - top.since < ${stepLimitMs}) return
      stop()
      if (!up) { top.phases.stuck = top.pending.length; console.warn("RESULT " + JSON.stringify(top.phases)); return }
      top.pending.shift().then()
      top.since = Date.now()
      if (top.pending.length > 0) start()
      else console.warn("RESULT " + JSON.stringify(top.phases))
    }
  }`);

const stripProbe = locked(`
  function find(item) {
    if (typeof item.strokeTrace === "function") return item
    for (var i = 0; i < item.children.length; i++) { var found = find(item.children[i]); if (found) return found }
    return null
  }
  function picture(canvas, draw) {
    var ctx = canvas.getContext("2d")
    ctx.reset()
    ctx.clearRect(-1, -1, canvas.width + 2, canvas.height + 2)
    ctx.strokeStyle = "#80c080"
    ctx.lineWidth = 1.6
    ctx.lineJoin = "round"
    draw(ctx)
    return canvas.toDataURL()
  }
  Component.onCompleted: {
    host.screenAwake = false
    host.designId = "seismograph"
    check.start()
  }
  Timer {
    id: check
    interval: 100
    onTriggered: {
      var canvas = top.find(host.item)
      var mid = canvas.height / 2
      function yOf(sample) { return mid - sample }
      var samples = host.item.samples.map(function(zero, i) { return Math.sin(i * 2.7) * (3 + 150 * Math.exp(-(i % 90) / 12)) })
      var last = samples.length - 1
      var empty = top.picture(canvas, function() {})
      var strips = top.picture(canvas, function(ctx) { canvas.strokeTrace(ctx, samples, yOf) })
      var whole = top.picture(canvas, function(ctx) {
        ctx.beginPath()
        for (var i = 0; i <= last; i++) ctx.lineTo(i / last * canvas.width, yOf(samples[i]))
        ctx.stroke()
      })
      console.warn("RESULT " + JSON.stringify({ drawn: strips !== empty, same: strips === whole }))
    }
  }`);

const focusProbe = (allowed) => locked(`
  property var took: []
  property var queue: ["Classic", "Ring", "Login"]
  property var lone: null
  readonly property var focusItem: host.Window.activeFocusItem
  readonly property bool typing: focusItem !== null && focusItem.echoMode !== undefined
  onTypingChanged: if (typing) took.push(queue[0])
  Item { id: elsewhere; parent: host.parent; anchors.fill: parent }
  Timer {
    interval: 60; repeat: true; running: host.Window.active
    property int waited: 0
    onTriggered: {
      if (${allowed} && top.lone && !top.typing && ++waited < 100) return
      waited = 0
      if (top.lone) { top.lone.destroy(); top.queue.shift() }
      host.visible = false
      elsewhere.forceActiveFocus()
      if (top.queue.length === 0) { stop(); console.warn("RESULT " + JSON.stringify({ took: top.took })); return }
      top.lone = Qt.createComponent("designs/" + top.queue[0] + ".qml").createObject(elsewhere, { width: 1920, height: 1080, loadBackground: false })
      if (${allowed}) top.lone.inputEnabled = true
    }
  }`);

describe("the lock designs", { concurrency: false, skip: quickshellSkip }, () => {
  test("every design takes a typed password, submits it with Enter, takes the next try, and shows a key within 100 ms", async (t) => {
    async function round() {
      const results = [];
      for (let shard = 0; shard < shards; shard++) {
        const { designs } = await runProbe(passwordProbe(shard), [], offline);
        results.push(...designs);
      }
      return results;
    }
    const results = await round();
    assert.ok(results.length >= 60, `only ${results.length} designs ran`);
    for (const { id, submitted, retyped, error } of results)
      assert.deepEqual({ id, submitted, retyped, error }, { id, submitted: ["aZ1"], retyped: "b", error: "" });
    for (let attempt = 1; attempt < rounds && results.some(({ keyMs }) => keyMs >= tapLimitMs); attempt++) {
      const again = await round();
      for (const result of results)
        result.keyMs = Math.min(result.keyMs, again.find(({ id }) => id === result.id).keyMs);
    }
    t.diagnostic(`${results.length} designs, slowest best key time ${Math.max(...results.map(({ keyMs }) => keyMs))} ms`);
    for (const { id, keyMs } of results)
      assert.ok(keyMs < tapLimitMs, `${id} took ${keyMs} ms, limit ${tapLimitMs} ms`);
  });

  test("a design takes the keyboard when its host allows it, and never before", async () => {
    const quietHost = [["LockHost.qml", "property bool inputEnabled: true", "property bool inputEnabled: false"]];
    const [never, allowed] = await Promise.all([false, true].map((allow) => runProbe(focusProbe(allow), quietHost, offline)));
    assert.deepEqual({ never: never.took, allowed: allowed.took }, { never: [], allowed: ["Classic", "Ring", "Login"] });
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

  test("the ghosts paint only the patches that they drift over, also while a wrong password scatters them", async () => {
    const { firstPaint, still, noticed, fled, scared, home } = await runProbe(ghostsProbe, [], offline);
    assert.deepEqual({ firstPaint, noticed, fled, home }, { firstPaint: true, noticed: 1, fled: true, home: true });
    assert.ok(still > 0, "the ghosts must drift");
    for (const share of [still, scared]) assert.ok(share <= ghostPatches * 1.05, `a tick paints ${share.toFixed(3)} of the screen, the limit is ${(ghostPatches * 1.05).toFixed(3)}`);
  });

  test("a ghost stays inside its patch at every end of its drift", async () => {
    const { seen } = await runProbe(patchProbe, tightPatches, offline);
    assert.equal(seen.length, 4 * 6);
    for (const { side, whole, cut } of seen) assert.deepEqual({ side, whole, cut }, { side, whole: true, cut: false });
  });

  test("the seismograph draws its trace in short strokes, at rest and while a wrong password shakes it", async () => {
    const { firstPaint, quiet, events, quake, shaken, swing, settled } = await runProbe(traceProbe, countedTrace, offline);
    assert.deepEqual({ firstPaint, events, quake, settled }, { firstPaint: true, events: 2, quake: 1, settled: true });
    assert.ok(swing > 20, `a wrong password must swing the pen, not by ${swing.toFixed(1)} px`);
    for (const { longest, drawn } of [quiet, shaken]) {
      assert.ok(longest > 1 && longest <= longestStroke * 1.05, `one stroke has ${longest} points, the limit is ${Math.floor(longestStroke * 1.05)}`);
      assert.ok(drawn <= tracePoints * 1.05, `one paint draws ${drawn} points, the limit is ${Math.floor(tracePoints * 1.05)}`);
    }
  });

  for (const scale of [1, 1.25, 5 / 3])
    test(`the strips of the seismograph give the same picture as one long stroke at scale ${scale.toFixed(2)}`, async () => {
      assert.deepEqual(await runProbe(stripProbe, [["designs/Seismograph.qml", "renderStrategy: Canvas.Cooperative", "renderStrategy: Canvas.Immediate"]], { ...offline, scale }), { drawn: true, same: true });
    });
});
