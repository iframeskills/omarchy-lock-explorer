const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadQmlJs, plain } = require("./qml-js.cjs");

const T = loadQmlJs("designs/Ttfx.js");
const P = { text: "#aabbcc", accent: "#112233", muted: "#445566", error: "#ff0000", background: "#000000" };
const ESC = "\u001b";

test("effect options carry the theme colors without the hash", () => {
  const final = ["--final-gradient-stops", "112233", "aabbcc", "--final-gradient-direction", "vertical"];
  assert.deepEqual(plain(T.effectArgs("wipe", P)), final);
  assert.deepEqual(plain(T.effectArgs("unstable", P)), ["--unstable-color", "ff0000", ...final]);
  assert.deepEqual(plain(T.effectArgs("pour", P)), ["--starting-color", "445566", ...final]);
  assert.deepEqual(plain(T.effectArgs("middleout", P)), ["--starting-color", "445566", ...final]);
  assert.deepEqual(plain(T.effectArgs("synthgrid", P)),
    ["--grid-gradient-stops", "445566", "112233", "--text-gradient-stops", "112233", "aabbcc"]);
  assert.deepEqual(plain(T.effectArgs("decrypt", P)).slice(0, 6), ["--typing-speed", "8", "--ciphertext-colors", "445566", "112233", "aabbcc"]);
  assert.equal(T.hex("#ffaabbcc"), "aabbcc");
  for (const effect of [...T.QUICK, ...T.SHOWY]) {
    const args = plain(T.effectArgs(effect, P));
    assert.ok(args.length > 0 && args.every((a) => !String(a).includes("#")), effect);
  }
});

test("an SGR code leaves the 24-bit foreground it sets", () => {
  assert.equal(T.sgr("38;2;255;0;16", null), "#ff0010");
  assert.equal(T.sgr("38;2;300;-4;x", null), "#ff0000");
  assert.equal(T.sgr("0", "#123456"), null);
  assert.equal(T.sgr("", "#123456"), null);
  assert.equal(T.sgr("39", "#123456"), null);
  assert.equal(T.sgr("1", "#123456"), "#123456");
  assert.equal(T.sgr("48;2;1;2;3", "#123456"), "#123456");
  assert.equal(T.sgr("48;2;1;2;3;38;2;4;5;6", null), "#040506");
  assert.equal(T.sgr("38;5;196", "#123456"), "#123456");
  assert.equal(T.sgr("38;5;0;38;2;9;9;9", null), "#090909");
  assert.equal(T.sgr("38;5;0", "#123456"), "#123456");
  assert.equal(T.sgr("48;5;39", "#123456"), "#123456");
  assert.equal(T.sgr("48;2;0;0;0", "#123456"), "#123456");
  assert.equal(T.sgr("1;5;0", "#123456"), null);
  assert.equal(T.sgr("38;2;1;2;3;0", null), null);
});

test("the chunk cache answers like parseChunk for every kind of code", () => {
  for (const code of ["38;2;1;2;3", "38;2;1;2;3", "0", "38;5;1", "1;38;2;7;7;7", "39", "38;2;9;8;7;0", "48;2;1;2;3", "30;2", "x8;2;0"])
    for (const before of ["", ESC + "[38;2;171;205;239m"]) {
      const chunk = before + "a " + ESC + "[" + code + "mb";
      assert.deepEqual(plain(T.chunkCached(chunk)), plain(T.parseChunk(chunk)), code + " after " + before);
    }
});

test("the chunk cache keeps its answers, and starts over once it is full", () => {
  T.chunkCache = {};
  T.chunkCacheSize = 0;
  const first = T.chunkCached("chunk 0");
  assert.equal(T.chunkCached("chunk 0"), first);
  assert.equal(T.chunkCacheSize, 1);
  for (let i = 1; i <= 8192; i++) T.chunkCached("chunk " + i);
  assert.equal(T.chunkCacheSize, 8193);
  assert.deepEqual(plain(T.chunkCached("one more").runs.map((run) => run.text)), ["one", "more"]);
  assert.equal(T.chunkCacheSize, 1);
  assert.equal(Object.keys(T.chunkCache).length, 1);
});

test("a row splits into runs at spaces and color changes", () => {
  const row = ESC + "[38;2;255;0;0mAB " + ESC + "[38;2;0;255;0mC" + ESC + "[0mD\rE";
  assert.deepEqual(plain(T.parseRow(row)), [
    { col: 0, text: "AB", color: "#ff0000" },
    { col: 3, text: "C", color: "#00ff00" },
    { col: 4, text: "DE", color: null },
  ]);
  assert.deepEqual(plain(T.parseRow("  x")), [{ col: 2, text: "x", color: null }]);
  assert.deepEqual(plain(T.parseRow("")), []);
});

test("a row skips escapes that are not colors", () => {
  assert.deepEqual(plain(T.parseRow(ESC + "[2J" + ESC + "[1;1Hab")), [{ col: 0, text: "ab", color: null }]);
  assert.deepEqual(plain(T.parseRow(ESC + "7xy")), [{ col: 0, text: "xy", color: null }]);
  assert.deepEqual(plain(T.parseRow(ESC + "[38;2;1;2;3")), []);
  assert.deepEqual(plain(T.parseRow(ESC + "[38;2;1;2;3mA" + ESC + "[mB")), [
    { col: 0, text: "A", color: "#010203" }, { col: 1, text: "B", color: null }]);
  assert.deepEqual(plain(T.parseRow(ESC + "[1@x" + ESC + "[2~y" + ESC + "[1\u007fzw")), [{ col: 0, text: "xyw", color: null }]);
});

test("plain text is centered on the canvas in the given color", () => {
  const frame = plain(T.plainFrame("ab\nc d", 10, 6, "#fff"));
  assert.equal(frame.length, 4);
  assert.deepEqual(frame.slice(0, 2), [[], []]);
  assert.deepEqual(frame[2], [{ col: 3, text: "ab", color: "#fff" }]);
  assert.deepEqual(frame[3], [{ col: 3, text: "c", color: "#fff" }, { col: 5, text: "d", color: "#fff" }]);
  const tight = plain(T.plainFrame("abcdef", 2, 0, "x"));
  assert.deepEqual(tight, [[{ col: 0, text: "abcdef", color: "x" }]]);
  assert.equal(plain(T.plainFrame("ab", 5, 1, "x"))[0][0].col, 1);
});

test("a custom input shows checking, the failure or the key status before idle", () => {
  const lock = (over) => Object.assign({ authenticatingPassword: false, errorState: false, failureMessage: "Wrong",
    fido2Active: false, fido2Status: "" }, over);
  assert.equal(T.inputStatus(null, "idle"), "idle");
  assert.equal(T.inputStatus(lock(), "idle"), "idle");
  assert.equal(T.inputStatus(lock({ authenticatingPassword: true, errorState: true }), "idle"), "Checking…");
  assert.equal(T.inputStatus(lock({ errorState: true, fido2Active: true }), "idle"), "Wrong");
  assert.equal(T.inputStatus(lock({ fido2Active: true }), "idle"), "Waiting for your key…");
  assert.equal(T.inputStatus(lock({ fido2Active: true, fido2Status: "Touch it" }), "idle"), "Touch it");
  assert.equal(T.inputStatus(lock({ fido2Active: true, fido2Status: "!" }), "idle"), "!");
});

test("the password shows as dots, or as text with the eye on, capped from the end", () => {
  const lock = (over) => Object.assign({ passwordVisible: false, fido2Active: false, passwordText: "secret" }, over);
  assert.equal(T.masked(null, "•", 10), "");
  assert.equal(T.masked(lock(), "•", 10), "••••••");
  assert.equal(T.masked(lock({ passwordVisible: true }), "•", 10), "secret");
  assert.equal(T.masked(lock({ passwordVisible: true, fido2Active: true }), "•", 10), "••••••");
  assert.equal(T.masked(lock({ passwordVisible: true }), "•", 6), "secret");
  assert.equal(T.masked(lock({ passwordVisible: true }), "•", 4), "…ret");
  assert.equal(T.masked(lock(), "*", 3), "…**");
});

test("block text draws the clock digits two cells per pixel and drops other characters", () => {
  const rows = T.blockText("1:a0").split("\n");
  assert.equal(rows.length, 5);
  assert.equal(rows[0], "  ██  " + "  " + "  " + "  " + "██████");
  assert.equal(rows[1], "████  " + "  " + "██" + "  " + "██  ██");
  assert.equal(rows[4], "██████" + "  " + "  " + "  " + "██████");
  assert.equal(T.blockText(""), "\n\n\n\n");
  assert.equal(T.blockText(7).split("\n")[0], "██████");
});
