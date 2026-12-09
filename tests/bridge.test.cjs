const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadQmlJs } = require("./qml-js.cjs");

function bridge() {
  const warnings = [];
  const B = loadQmlJs("Bridge.js");
  B.console = { warn: (m) => warnings.push(m) };
  return { B, warnings };
}

test("publish hands the facade to every listener and current() returns it", () => {
  const { B } = bridge();
  const seen = [];
  B.subscribe((api) => seen.push(api));
  const facade = { name: "service" };
  B.publish(facade);
  assert.equal(B.current(), facade);
  assert.deepEqual(seen, [facade]);
  B.publish(undefined);
  assert.equal(B.current(), null);
  assert.deepEqual(seen, [facade, null]);
});

test("unpublish clears only the facade that is still published", () => {
  const { B } = bridge();
  const old = {}, fresh = {};
  let calls = 0;
  B.subscribe(() => calls++);
  B.publish(old);
  B.publish(fresh);
  B.unpublish(old);
  assert.equal(B.current(), fresh);
  assert.equal(calls, 2);
  B.unpublish(fresh);
  assert.equal(B.current(), null);
  assert.equal(calls, 3);
});

test("the unsubscribe function removes only its own listener, once", () => {
  const { B } = bridge();
  const seen = [];
  const offA = B.subscribe(() => seen.push("a"));
  B.subscribe(() => seen.push("b"));
  offA();
  offA();
  B.publish({});
  assert.deepEqual(seen, ["b"]);
  assert.equal(B.listeners.length, 1);
});

test("a listener that is not a function is refused", () => {
  const { B } = bridge();
  const off = B.subscribe("nope");
  assert.equal(typeof off, "function");
  off();
  assert.equal(B.listeners.length, 0);
});

test("a failing listener is logged and the others still run", () => {
  const { B, warnings } = bridge();
  const seen = [];
  B.subscribe(() => { throw new Error("boom"); });
  B.subscribe((api) => seen.push(api));
  B.publish(1);
  assert.deepEqual(seen, [1]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /boom/);
});

test("a listener that unsubscribes while notified does not skip the next one", () => {
  const { B } = bridge();
  const seen = [];
  let off;
  off = B.subscribe(() => { seen.push("a"); off(); });
  B.subscribe(() => seen.push("b"));
  B.publish({});
  assert.deepEqual(seen, ["a", "b"]);
});
