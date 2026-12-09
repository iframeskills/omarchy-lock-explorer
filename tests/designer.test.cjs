const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadQmlJs, plain, inside } = require("./qml-js.cjs");

const X = loadQmlJs("Designer.js");
const doc = (value) => inside(X, value);
const W = 1920, H = 1080;

function node(over) {
  return Object.assign({ id: "n1", kind: "clock", anchor: "center", dx: 0, dy: 0, w: 0, h: 0, spec: {} }, over);
}

test("corners are whole pixels from 0 to 24, and junk gets the default", () => {
  assert.equal(X.clampCorners(3.6), 4);
  assert.equal(X.clampCorners("12"), 12);
  assert.equal(X.clampCorners(-5), 0);
  assert.equal(X.clampCorners(24.4), 24);
  assert.equal(X.clampCorners(25), 24);
  assert.equal(X.clampCorners("abc"), X.DEFAULT_CORNERS);
  assert.equal(X.clampCorners(undefined), 6);
});

test("each anchor names its column and row of the 3 by 3 grid", () => {
  X.ANCHORS.forEach((anchor, i) => {
    assert.equal(X.anchorCol(anchor), i % 3, anchor);
    assert.equal(X.anchorRow(anchor), Math.floor(i / 3), anchor);
    assert.equal(X.anchorFor(i % 3, Math.floor(i / 3)), anchor);
  });
  assert.equal(X.anchorCol("nonsense"), 1);
  assert.equal(X.anchorRow("nonsense"), 1);
});

test("a drop point picks the anchor of the screen third it lands in", () => {
  assert.equal(X.anchorAt(299, 199, 900, 600), "topLeft");
  assert.equal(X.anchorAt(300, 200, 900, 600), "center");
  assert.equal(X.anchorAt(600, 400, 900, 600), "center");
  assert.equal(X.anchorAt(601, 401, 900, 600), "bottomRight");
  assert.equal(X.anchorAt(450, 10, 900, 600), "top");
  assert.equal(X.anchorAt(10, 590, 900, 600), "bottomLeft");
  assert.equal(X.anchorAt(890, 300, 900, 600), "right");
});

test("an offset from each anchor places the node edge where the anchor says", () => {
  assert.equal(X.xFor(node({ anchor: "topLeft", dx: 30 }), 100, W), 30);
  assert.equal(X.xFor(node({ anchor: "right", dx: -30 }), 100, W), W - 130);
  assert.equal(X.xFor(node({ anchor: "top", dx: 10 }), 100, W), (W - 100) / 2 + 10);
  assert.equal(X.yFor(node({ anchor: "topRight", dy: 40 }), 50, H), 40);
  assert.equal(X.yFor(node({ anchor: "bottom", dy: -20 }), 50, H), H - 70);
  assert.equal(X.yFor(node({ anchor: "left", dy: -5 }), 50, H), (H - 50) / 2 - 5);
});

test("dxFor and dyFor invert xFor and yFor for every anchor", () => {
  for (const anchor of X.ANCHORS) {
    const n = node({ anchor, dx: 0, dy: 0 });
    n.dx = X.dxFor(anchor, 333, 120, W);
    n.dy = X.dyFor(anchor, 222, 80, H);
    assert.equal(X.xFor(n, 120, W), 333, anchor);
    assert.equal(X.yFor(n, 80, H), 222, anchor);
  }
});

test("re-anchoring keeps the node on the same pixels", () => {
  for (const from of X.ANCHORS) for (const to of X.ANCHORS) {
    const n = node({ anchor: from, dx: 40, dy: -30 });
    const x = X.xFor(n, 200, W), y = X.yFor(n, 100, H);
    assert.equal(X.reanchor(n, to, 200, 100, W, H), n);
    assert.equal(n.anchor, to);
    assert.equal(X.xFor(n, 200, W), x, from + " to " + to);
    assert.equal(X.yFor(n, 100, H), y, from + " to " + to);
  }
  const odd = X.reanchor(node({ anchor: "topLeft", dx: 0, dy: 0 }), "center", 101, 51, W, H);
  assert.ok(Number.isInteger(odd.dx) && Number.isInteger(odd.dy));
});

test("kinds answer what they are, and an unknown kind is none of it", () => {
  assert.equal(X.kind("nope"), null);
  assert.equal(X.kind("clock").name, X.kindName("clock"));
  assert.equal(X.kindName("nope"), "nope");
  assert.equal(X.isFill({ kind: "wallpaper" }), true);
  assert.equal(X.isFill({ kind: "clock" }), false);
  assert.equal(X.isInput({ kind: "password" }), true);
  assert.equal(X.isInput({ kind: "dots" }), true);
  assert.equal(X.isInput({ kind: "label" }), false);
  assert.equal(X.isSized({ kind: "panel" }), true);
  assert.equal(X.isSized({ kind: "date" }), false);
  assert.equal(X.isSquare({ kind: "avatar" }), true);
  assert.equal(X.isSquare({ kind: "panel" }), false);
  for (const check of ["isFill", "isInput", "isSized", "isSquare"]) {
    assert.equal(X[check](null), false, check);
    assert.equal(X[check]({ kind: "nope" }), false, check);
  }
});

test("the palette of a group lists its kinds sorted by name", () => {
  const text = X.paletteFor("Text");
  assert.ok(text.length > 1);
  assert.ok(text.every((p) => p.kind.group === "Text"));
  const names = text.map((p) => p.kind.name);
  assert.deepEqual(plain(names), plain(names).sort((a, b) => a.localeCompare(b)));
  assert.deepEqual(plain(X.paletteFor("Nothing")), []);
});

test("a new node copies its kind's defaults and never shares them", () => {
  assert.equal(X.newNode("nope", "n1"), null);
  const pw = X.newNode("password", "n7");
  assert.deepEqual(plain(pw), { id: "n7", kind: "password", anchor: "center", dx: 0, dy: 0, w: 400, h: 60,
    spec: plain(X.KINDS.password.spec) });
  pw.spec.placeholder = "changed";
  assert.notEqual(X.KINDS.password.spec.placeholder, "changed");
  const clock = X.newNode("clock", "n1");
  assert.equal(clock.w, 0);
  assert.equal(clock.h, 0);
});

test("ids are the first free nN", () => {
  assert.equal(X.nextId({ nodes: [] }), "n1");
  assert.equal(X.nextId({ nodes: [{ id: "n1" }, { id: "n3" }] }), "n2");
  assert.equal(X.nextIdFrom(["n1", "n2", "n4"]), "n3");
  assert.equal(X.nextIdFrom([]), "n1");
});

test("an empty layout has the defaults, and the starter one can unlock", () => {
  assert.deepEqual(plain(X.emptyDoc()), { v: 1, name: "My Layout", corners: 6, nodes: [] });
  assert.equal(X.emptyDoc("Mine").name, "Mine");
  const doc = X.starterDoc("Start");
  assert.equal(doc.name, "Start");
  assert.deepEqual(plain(doc.nodes.map((n) => [n.id, n.kind, n.anchor, n.dx, n.dy])), [
    ["n1", "wallpaper", "center", 0, 0],
    ["n2", "clock", "center", 0, -170],
    ["n3", "date", "center", 0, -60],
    ["n4", "password", "center", 0, 40],
    ["n5", "status", "center", 0, 110],
  ]);
  assert.match(X.generate(doc, "lock-explorer"), /inputItem: n4\.inputItem/);
});

test("a name loses control and line break characters, and an empty one gets the default", () => {
  assert.equal(X.cleanName("  Hi\nthere x\u0007  "), "Hi there x");
  assert.equal(X.cleanName("a".repeat(100)).length, 80);
  assert.equal(X.cleanName(" \t "), "My Layout");
  assert.equal(X.cleanName(null), "My Layout");
});

test("validate refuses what is not a layout", () => {
  assert.equal(X.validate(null), null);
  assert.equal(X.validate("text"), null);
  assert.equal(X.validate({ nodes: "x" }), null);
  assert.equal(X.validate({}), null);
});

test("validate drops unknown kinds and repairs every field of a node", () => {
  const out = X.validate(doc({
    name: "Bad\nname", corners: 99,
    nodes: [
      { id: "n1", kind: "nope" },
      { id: "n2", kind: "clock", anchor: "middle", dx: "4.6", dy: "x", w: -10, h: 12.4, spec: "junk" },
      { id: "n3", kind: "panel", anchor: "bottomRight", dx: -20.5, dy: -9.5, w: 300, h: 200, spec: { color: "accent" } },
      null,
    ],
  }));
  assert.equal(out.v, 1);
  assert.equal(out.name, "Bad name");
  assert.equal(out.corners, 24);
  assert.deepEqual(plain(out.nodes), [
    { id: "n2", kind: "clock", anchor: "center", dx: 5, dy: 0, w: 0, h: 12, spec: plain(X.KINDS.clock.spec) },
    { id: "n3", kind: "panel", anchor: "bottomRight", dx: -20, dy: -9, w: 300, h: 200, spec: { color: "accent" } },
  ]);
});

test("validate gives a bad or repeated id one that no other node claims", () => {
  const out = X.validate(doc({ nodes: [
    { id: "n2; Item {}", kind: "label" },
    { id: "n1", kind: "label" },
    { id: "n1", kind: "label" },
    { id: "n9999999", kind: "label" },
    { id: "n3", kind: "label" },
  ] }));
  const ids = out.nodes.map((n) => n.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => /^n[0-9]{1,6}$/.test(id)));
  assert.equal(ids[1], "n1");
  assert.equal(ids[4], "n3");
  assert.equal(ids[0], "n2");
});

test("a canvas node becomes a plain record, with nodeId before id", () => {
  const spec = { a: { b: 1 } };
  const p = X.plainNode({ nodeId: "n4", id: "ignored", kind: "clock", anchor: "top", dx: 1.6, dy: NaN, w: 9.4, h: 2.5, spec });
  assert.deepEqual(plain(p), { id: "n4", kind: "clock", anchor: "top", dx: 2, dy: 0, w: 9, h: 3, spec: { a: { b: 1 } } });
  spec.a.b = 2;
  assert.equal(p.spec.a.b, 1);
  assert.equal(X.plainNode({ nodeId: "", id: "n8", kind: "clock" }).id, "n8");
  assert.equal(X.plainNode({ id: "n8", kind: "clock" }).id, "n8");
  assert.deepEqual(plain(X.plainNode({ id: "n8", kind: "clock" }).spec), {});
  assert.deepEqual(plain(X.idsOf([{ nodeId: "n2", id: "x" }, { nodeId: "", id: "n5" }, { id: "n6" }])), ["n2", "n5", "n6"]);
  assert.deepEqual(plain(X.idsOf(null)), []);
});

test("docOf builds a layout from canvas nodes", () => {
  const doc = X.docOf([{ nodeId: "n1", kind: "clock", anchor: "center", dx: 0, dy: 0, w: 0, h: 0 }], "", 30);
  assert.equal(doc.name, "My Layout");
  assert.equal(doc.corners, 24);
  assert.equal(doc.v, 1);
  assert.equal(doc.nodes.length, 1);
  assert.equal(X.docOf(null, "x", 3).nodes.length, 0);
});

test("a generated file reads back as the layout it was made from", () => {
  const doc = X.starterDoc("Round trip");
  doc.corners = 11;
  doc.nodes[1].anchor = "topRight";
  doc.nodes[1].dx = -50;
  const text = X.generate(doc, "lock-explorer");
  assert.deepEqual(plain(X.parse(text)), plain(X.validate(doc)));
  assert.equal(X.isDesignerFile(text), true);
  assert.equal(X.serialize(doc), JSON.stringify(doc));
});

test("parse finds the layout line only near the top and only when it is valid", () => {
  const line = "// " + X.MARKER + JSON.stringify(X.emptyDoc("Near"));
  assert.equal(X.parse(line).name, "Near");
  assert.equal(X.parse("\n".repeat(39) + line).name, "Near");
  assert.equal(X.parse("\n".repeat(40) + line), null);
  assert.equal(X.parse("// " + X.MARKER + "{broken"), null);
  assert.equal(X.parse("// " + X.MARKER + '{"nodes": 3}'), null);
  assert.equal(X.parse("import QtQuick\nItem {}"), null);
  assert.equal(X.parse(undefined), null);
  assert.equal(X.isDesignerFile("Item {}"), false);
});

test("generate writes each node with its anchors, size and spec", () => {
  const gen = doc({ name: "Gen", corners: 9, nodes: [
    { id: "n1", kind: "wallpaper", anchor: "topLeft", dx: 5, dy: 5 },
    { id: "n2", kind: "panel", anchor: "topLeft", dx: 12, dy: 34, w: 300, h: 200, spec: { color: "accent" } },
    { id: "n3", kind: "avatar", anchor: "bottomRight", dx: -16, dy: -18, w: 90, h: 90 },
    { id: "n4", kind: "clock", anchor: "center", dx: 7, dy: -8 },
  ] });
  const lines = X.generate(gen, "my-plugin").split("\n");
  const block = (id) => {
    const at = lines.indexOf("    id: " + id);
    return lines.slice(at, lines.indexOf("  }", at));
  };
  assert.ok(lines.includes('import "../plugins/my-plugin/designs"'));
  assert.ok(lines.includes("  chromeRadius: 9"));
  assert.ok(lines.includes("  inputItem: fallbackInput"));
  assert.ok(lines.some((l) => l.startsWith("  LockInput { id: fallbackInput;")));
  assert.deepEqual(block("n1"), ["    id: n1", "    lock: lock", '    kind: "wallpaper"', "    fillParent: true",
    "    spec: (" + JSON.stringify(X.KINDS.wallpaper.spec) + ")"]);
  assert.deepEqual(block("n2"), ["    id: n2", "    lock: lock", '    kind: "panel"',
    "    anchors.left: parent.left", "    anchors.leftMargin: 12",
    "    anchors.top: parent.top", "    anchors.topMargin: 34",
    "    fixedWidth: 300", "    fixedHeight: 200", '    spec: ({"color":"accent"})']);
  assert.deepEqual(block("n3").slice(3, 8), [
    "    anchors.right: parent.right", "    anchors.rightMargin: 16",
    "    anchors.bottom: parent.bottom", "    anchors.bottomMargin: 18",
    "    fixedWidth: 90"]);
  assert.ok(!block("n3").some((l) => l.includes("fixedHeight")));
  assert.deepEqual(block("n4").slice(3, 7), [
    "    anchors.horizontalCenter: parent.horizontalCenter", "    anchors.horizontalCenterOffset: 7",
    "    anchors.verticalCenter: parent.verticalCenter", "    anchors.verticalCenterOffset: -8"]);
  assert.ok(!block("n4").some((l) => l.includes("fixed")));
  assert.equal(lines.filter((l) => l === "  DesignerItem {").length, 4);
  assert.equal(lines[lines.length - 1], "");
  assert.equal(lines[lines.length - 2], "}");
});

test("generate takes the first input as the field and leaves the fallback out", () => {
  const text = X.generate(doc({ name: "In", nodes: [
    { id: "n1", kind: "label" }, { id: "n2", kind: "dots" }, { id: "n3", kind: "password" },
  ] }), "p");
  assert.match(text, /inputItem: n2\.inputItem/);
  assert.doesNotMatch(text, /fallbackInput/);
});

test("generate indents custom QML and keeps a line break out of the name comment", () => {
  const text = X.generate(doc({ name: "Evil\nItem { }", nodes: [
    { id: "n1", kind: "custom", spec: { qml: "Text {\n\n  text: \"hi\"\n}" } },
  ] }), "p");
  const lines = text.split("\n");
  assert.equal(lines[0], "// Evil Item { } — made with the lock screen designer.");
  const at = lines.indexOf("    id: n1");
  const body = lines.slice(at, lines.indexOf("  }", at));
  assert.deepEqual(body.slice(-4), ["    Text {", "", '      text: "hi"', "    }"]);
  assert.ok(!body.some((l) => l.startsWith("    spec:")));
});

test("generate of something that is no layout still gives a lock screen", () => {
  const text = X.generate(null, "p");
  assert.match(text, /^\/\/ My Layout — made/);
  assert.match(text, /chromeRadius: 0\n/);
  assert.match(text, /inputItem: fallbackInput/);
  assert.doesNotMatch(text, /DesignerItem/);
});

test("a component keeps its nodes relative to the group's top-left corner", () => {
  assert.equal(X.makeComponent("x", [], []), null);
  assert.equal(X.makeComponent("x", null, []), null);
  const nodes = [
    { nodeId: "n1", kind: "panel", anchor: "center", dx: 0, dy: 0, w: 300, h: 200 },
    { nodeId: "n2", kind: "clock", anchor: "top", dx: 0, dy: 0, w: 0, h: 0 },
  ];
  const comp = X.makeComponent("", nodes, [{ x: 100, y: 50, w: 300, h: 200 }, { x: 150.4, y: 20, w: 120.6, h: 40 }]);
  assert.equal(comp.name, "Component");
  assert.equal(comp.v, 1);
  assert.equal(comp.w, 300);
  assert.equal(comp.h, 230);
  assert.deepEqual(plain(comp.nodes.map((n) => [n.id, n.rx, n.ry, n.rw, n.rh])), [["n1", 0, 30, 300, 200], ["n2", 50, 0, 121, 40]]);
  assert.equal(X.makeComponent("Card", nodes, [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 1, h: 1 }]).name, "Card");
});

test("a component slug is lowercase words joined by dashes", () => {
  assert.equal(X.componentSlug("  Glass Card #2! "), "glass-card-2");
  assert.equal(X.componentSlug("--"), "component");
  assert.equal(X.componentSlug(undefined), "component");
});

test("an instantiated component lands at the drop point with fresh ids", () => {
  const comp = { w: 300, h: 100, nodes: [
    { id: "n1", kind: "panel", anchor: "top", dx: 1, dy: 1, w: 300, h: 100, rx: 0, ry: 0, rw: 300, rh: 100, spec: {} },
    { id: "n2", kind: "gone", rx: 0, ry: 0 },
    { id: "n3", kind: "clock", w: 0, h: 0, rx: 20, ry: 10, rw: 80, rh: 40, spec: {} },
  ] };
  const taken = ["n1", "n2"];
  const made = X.instantiate(taken, comp, 1500, 900, W, H);
  assert.deepEqual(taken, ["n1", "n2"]);
  assert.deepEqual(plain(made.map((n) => n.id)), ["n3", "n4"]);
  for (const n of made) {
    assert.equal(n.anchor, "bottomRight");
    for (const k of ["rx", "ry", "rw", "rh"]) assert.ok(!(k in n), k);
  }
  assert.equal(X.xFor(made[0], 300, W), 1500);
  assert.equal(X.yFor(made[0], 100, H), 900);
  assert.equal(X.xFor(made[1], 80, W), 1520);
  assert.equal(X.yFor(made[1], 40, H), 910);
  assert.equal(X.instantiate(null, { nodes: [{ kind: "clock" }] }, 0, 0, W, H)[0].anchor, "topLeft");
  assert.deepEqual(plain(X.instantiate([], {}, 0, 0, W, H)), []);
});

test("a small layout generates exactly this design file", () => {
  const layout = { v: 1, name: "Tiny", corners: 3, nodes: [
    { id: "n1", kind: "label", anchor: "top", dx: 0, dy: 40, w: 0, h: 0, spec: { text: "Hi" } },
    { id: "n2", kind: "custom", anchor: "bottomLeft", dx: 10, dy: -10, w: 200, h: 50, spec: { qml: "Item {\n\n}" } },
  ] };
  assert.equal(X.generate(doc(layout), "lock-explorer"), [
    "// Tiny — made with the lock screen designer.",
    "// Open it there again with E in the explorer (omarchy-shell lock explore).",
    "// Everything below the layout line is generated from it: edit the code by",
    "// hand and the next save from the designer replaces it.",
    "// designer:1:" + JSON.stringify(layout),
    "import QtQuick",
    "import QtQuick.Effects",
    "import qs.Commons",
    "import qs.Commons as Commons",
    'import "../plugins/lock-explorer/designs"',
    "",
    "DesignBase {",
    "  id: lock",
    "  chromeRadius: 3",
    "  inputItem: fallbackInput",
    "",
    "  MouseArea {",
    "    anchors.fill: parent",
    "    hoverEnabled: true",
    "    onClicked: { lock.wakeRequested(); lock.forcePasswordFocus() }",
    "    onPositionChanged: lock.wakeRequested()",
    "  }",
    "",
    "  // No input component in the layout — this keeps the screen unlockable.",
    "  LockInput { id: fallbackInput; lock: lock; anchors.centerIn: parent; width: 1; height: 1; opacity: 0 }",
    "",
    "  // Text",
    "  DesignerItem {",
    "    id: n1",
    "    lock: lock",
    '    kind: "label"',
    "    anchors.horizontalCenter: parent.horizontalCenter",
    "    anchors.horizontalCenterOffset: 0",
    "    anchors.top: parent.top",
    "    anchors.topMargin: 40",
    '    spec: ({"text":"Hi"})',
    "  }",
    "",
    "  // Custom QML",
    "  DesignerItem {",
    "    id: n2",
    "    lock: lock",
    '    kind: "custom"',
    "    anchors.left: parent.left",
    "    anchors.leftMargin: 10",
    "    anchors.bottom: parent.bottom",
    "    anchors.bottomMargin: 10",
    "    fixedWidth: 200",
    "    fixedHeight: 50",
    "",
    "    Item {",
    "",
    "    }",
    "  }",
    "}",
    "",
  ].join("\n"));
});

test("an input as the first node is the field, and a one pixel size is still written", () => {
  const text = X.generate(doc({ nodes: [
    { id: "n1", kind: "password" }, { id: "n2", kind: "line", w: 1, h: 1 },
  ] }), "p");
  assert.match(text, /inputItem: n1\.inputItem/);
  assert.match(text, /fixedWidth: 1\n    fixedHeight: 1\n/);
});

test("short names, slugs and node ids of one character are kept", () => {
  assert.equal(X.cleanName("A"), "A");
  assert.equal(X.componentSlug("A"), "a");
  assert.equal(X.plainNode({ nodeId: "7", id: "n8", kind: "clock" }).id, "7");
  assert.deepEqual(plain(X.idsOf([{ nodeId: "7", id: "n8" }])), ["7"]);
});

test("validate keeps ids of several digits and replaces a bare n", () => {
  const out = X.validate(doc({ nodes: [{ id: "n10", kind: "label" }, { id: "n", kind: "label" }] }));
  assert.deepEqual(plain(out.nodes.map((n) => n.id)), ["n10", "n1"]);
});

test("missing or junk numbers in a node become 0", () => {
  const v = X.validate(doc({ nodes: [{ id: "n1", kind: "label", dx: "x", w: "y" }] })).nodes[0];
  assert.deepEqual([v.dx, v.dy, v.w, v.h], [0, 0, 0, 0]);
  const p = X.plainNode({ id: "n1", kind: "clock" });
  assert.deepEqual([p.dx, p.dy, p.w, p.h], [0, 0, 0, 0]);
});

test("a component's group centre picks the anchor, and its own size beats the rendered one", () => {
  const at = (x, y, comp) => X.instantiate([], comp, x, y, 1800, 900)[0];
  assert.equal(at(500, 0, { w: 200, h: 0, nodes: [{ kind: "clock" }] }).anchor, "top");
  assert.equal(at(0, 250, { w: 0, h: 120, nodes: [{ kind: "clock" }] }).anchor, "left");
  assert.equal(at(1700, 0, { nodes: [{ kind: "clock" }] }).anchor, "topRight");
  const bottomRight = { w: 100, h: 100, nodes: [
    { kind: "line", w: 1, h: 1, rw: 50, rh: 50 },
    { kind: "clock", w: 0, h: 0 },
  ] };
  const [line, clock] = X.instantiate([], bottomRight, 1700, 800, 1800, 900);
  assert.deepEqual([line.dx, line.dy], [-99, -99]);
  assert.deepEqual([clock.dx, clock.dy], [-100, -100]);
});
