const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { loadQmlJs, plain } = require("./qml-js.cjs");

const D = loadQmlJs("Designs.js");
const ids = (list) => plain(list.map((d) => d.id));
const mine = { id: "my-glow", file: "", name: "Glow", tags: ["custom"] };
const myClip = { id: "my-clip", name: "Clip", clip: true, tags: ["custom"] };
const mySeason = { id: "my-snow", name: "Snow", anim: true, tags: ["seasonal"] };

test("every built-in design has a unique id and a file in designs/", () => {
  const seen = new Set();
  for (const d of [...D.DESIGNS, ...D.HIDDEN]) {
    assert.ok(!seen.has(d.id), "duplicate id " + d.id);
    seen.add(d.id);
    assert.ok(fs.existsSync(path.join(__dirname, "..", "designs", d.file)), d.file);
  }
  assert.ok(seen.has(D.DEFAULT_ID));
});

test("the navs split designs into stylings, animations and seasonal ones", () => {
  const user = [mine, myClip, mySeason];
  const stylings = ids(D.stylings(user));
  const animations = ids(D.animations(user));
  const seasonal = ids(D.seasonal(user));
  assert.ok(stylings.includes("card") && stylings.includes("my-glow"));
  assert.ok(animations.includes("aurora") && animations.includes("storm") && animations.includes("my-clip"));
  assert.ok(seasonal.includes("ghosts") && seasonal.includes("my-snow"));
  assert.ok(!stylings.includes("aurora") && !stylings.includes("storm") && !stylings.includes("ghosts"));
  assert.ok(!animations.includes("card") && !animations.includes("cobweb") && !animations.includes("my-snow"));
  assert.ok(!seasonal.includes("card") && !seasonal.includes("aurora"));
  assert.equal(stylings.length + animations.length + seasonal.length, D.DESIGNS.length + user.length);
});

test("animated and seasonal checks take a missing design or missing tags", () => {
  assert.equal(D.isAnimated(null), false);
  assert.equal(D.isAnimated({ anim: "yes" }), false);
  assert.equal(D.isAnimated({ clip: true }), true);
  assert.equal(D.isSeasonal(undefined), false);
  assert.equal(D.isSeasonal({}), false);
  assert.equal(D.isSeasonal({ tags: ["dark", "seasonal"] }), true);
});

test("a category lists the designs with its tag, and all or none lists every design", () => {
  assert.deepEqual(ids(D.inCategory("all", [mine])), ids(D.all([mine])));
  assert.deepEqual(ids(D.inCategory("", [mine])), ids(D.all([mine])));
  assert.deepEqual(ids(D.inCategory("custom", [mine, { id: "untagged" }])), ["my-glow"]);
  const clock = ids(D.inCategory("clock"));
  assert.ok(clock.includes("analog") && !clock.includes("classic"));
  assert.equal(D.all().length, D.DESIGNS.length);
  assert.equal(D.categories()[0].id, "all");
});

test("only built-in designs with a Plymouth twin are boot capable", () => {
  const boot = ids(D.bootCapable());
  assert.deepEqual(boot.sort(), ["eyes", "river", "storm", "terminal"]);
  for (const id of boot) assert.ok(fs.existsSync(path.join(__dirname, "..", "plymouth", id)), id);
});

test("byId finds built-in, user and hidden designs", () => {
  assert.equal(D.byId("card").id, "card");
  assert.equal(D.byId("zen").file, "Zen.qml");
  assert.equal(D.byId("my-glow", [mine]).name, "Glow");
  assert.equal(D.byId("companion").file, "Companion.qml");
  assert.equal(D.byId("nope"), null);
});

test("tabOf names the tab that lists a design, and the stylings for a design that no tab lists", () => {
  const lists = { styling: D.stylings([mine]), animation: D.animations([mine]), seasonal: D.seasonal([mine]) };
  for (const [tab, list] of Object.entries(lists)) for (const { id } of list) assert.equal(D.tabOf(id, [mine]), tab, id);
  assert.equal(D.tabOf("companion"), "styling");
  assert.equal(D.tabOf("nope"), "styling");
});

test("an unknown id resolves to the default design", () => {
  assert.equal(D.resolve("zen").id, "zen");
  assert.equal(D.resolve("my-glow", [mine]).id, "my-glow");
  assert.equal(D.resolve("gone").id, D.DEFAULT_ID);
  assert.equal(D.resolve(undefined).id, "card");
});

test("a user design file gets a safe id and a readable name", () => {
  assert.deepEqual(plain(D.fromUserFile("/home/u/.config/omarchy/lock-designs/MyNeon_Clock.qml")), {
    id: "my-myneon-clock",
    name: "My Neon Clock",
    description: "Custom design from ~/.config/omarchy/lock-designs",
    tags: ["custom"],
    path: "file:///home/u/.config/omarchy/lock-designs/MyNeon_Clock.qml",
  });
  assert.equal(D.fromUserFile("/x/big-Bad wolf.qml").id, "my-big-bad-wolf");
  assert.equal(D.fromUserFile("/x/big-Bad wolf.qml").name, "big Bad wolf");
  assert.equal(D.fromUserFile("/x/Clock2Go.qml").id, "my-clock2go");
  assert.equal(D.fromUserFile("/x/Clock2Go.qml").name, "Clock2 Go");
});
