const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
function loadLibrary(file) {
  let source = fs.readFileSync(file, "utf8").replace(/^\.pragma library\s*/, "");
  const context = {};
  source = source.replace(/^\.import "([^"]+)" as (\w+)\s*$/gm, (_, imported, name) => {
    context[name] = loadLibrary(path.resolve(path.dirname(file), imported));
    return "";
  });
  vm.runInNewContext(source, context);
  return context;
}
const S = loadLibrary(path.join(root, "designs/Strings.js"));

test("every language has every line", () => {
  const langs = Array.from(Object.keys(S.TEXT));
  const all = new Set(langs.flatMap((l) => Object.keys(S.TEXT[l])));
  for (const l of langs) {
    const missing = [...all].filter((k) => !(k in S.TEXT[l]));
    assert.deepEqual(missing, [], `${l} is missing lines`);
  }
  assert.deepEqual([...langs].sort(), Array.from(S.LANGUAGES, (l) => l.id).filter((id) => id !== "en").sort());
});

test("placeholders survive translation", () => {
  for (const [l, table] of Object.entries(S.TEXT))
    for (const [k, v] of Object.entries(table))
      assert.equal((v.match(/%1/g) || []).length, (k.match(/%1/g) || []).length, `${l}: ${k}`);
});

test("every lock.tr() text in a design is a known line", () => {
  const keys = new Set(Object.keys(S.TEXT.de).map((k) => k.toLowerCase()));
  const dir = path.join(root, "designs");
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".qml"))) {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    // A line German spells the same (Kernel) still has to be in the table.
    const one = (t) => keys.has(t.toLowerCase().replace(/^[^a-z0-9%]+/, "").trim());
    for (const m of text.matchAll(/\btr\("((?:[^"\\]|\\.)*)"\)/g)) {
      const t = JSON.parse(`"${m[1]}"`);
      assert.ok(one(t) || t.split(/\s+·\s+/).every(one) || S.tr("de", t) !== t, `${file}: "${m[1]}" has no translation`);
    }
  }
  assert.ok(keys.size > 0);
});

test("parts, icons and case are kept", () => {
  assert.equal(S.tr("de", "󰌾  Locked  ·  Esc clears input"), "󰌾  Gesperrt  ·  Esc löscht die Eingabe");
  assert.equal(S.tr("de", "󰌾  LOCKED"), "󰌾  GESPERRT");
  assert.equal(S.tr("da", "enter to unlock"), "enter låser op");
  assert.equal(S.tr("de", "%1 failed attempts"), "%1 Fehlversuche");
  assert.equal(S.tr("pl", "1 failed attempt"), "1 nieudana próba");
  assert.equal(S.tr("en", "Locked"), "Locked");
  assert.equal(S.tr("de", "Not a line"), "Not a line");
});

const U = loadLibrary(path.join(root, "ExplorerStrings.js"));

test("the explorer has every line in every language", () => {
  const langs = Object.keys(U.TEXT);
  assert.deepEqual([...langs].sort(), Object.keys(S.TEXT).sort());
  const all = new Set(langs.flatMap((l) => Object.keys(U.TEXT[l])));
  for (const l of langs) {
    assert.deepEqual([...all].filter((k) => !(k in U.TEXT[l])), [], `${l} is missing lines`);
    for (const [k, v] of Object.entries(U.TEXT[l]))
      for (const p of ["%1", "%2"])
        assert.equal(v.split(p).length, k.split(p).length, `${l}: ${k}`);
  }
});

test("every explorer language keeps the lines it had before the split into language files", () => {
  const contract = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/explorer-string-keys.json"), "utf8"));
  assert.deepEqual(Object.keys(U.TEXT), contract.languages);
  for (const l of contract.languages)
    assert.deepEqual(Object.keys(U.TEXT[l]).sort(), contract.keys, `${l} differs from the saved lines`);
});

test("every tr() text in the explorer, designer and editor is a known line", () => {
  const keys = new Set(Object.keys(U.TEXT.de).map((k) => k.toLowerCase()));
  const one = (t) => keys.has(t.toLowerCase().replace(/^[^a-z0-9%]+/, ""));
  const known = (t) => one(t) || t.split(/\s+·\s+/).every(one);
  const files = fs.readdirSync(root).filter((file) => /^(Explorer|Designer|Editor).*\.qml$/.test(file));
  let count = 0;
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    const found = [];
    for (const m of text.matchAll(/\b(?:root|designer|editor|field)\.tr\("((?:[^"\\]|\\.)*)"\)/g)) found.push(m[1]);
    for (const m of text.matchAll(/\b(?:root|designer|editor|field)\.tr\([^()"]*\?\s*"([^"]*)"\s*:\s*"([^"]*)"\)/g)) found.push(m[1], m[2]);
    for (const t of found) assert.ok(known(JSON.parse(`"${t}"`)), `${file}: "${t}" has no translation`);
    count += found.length;
  }
  assert.ok(count > 250);
});

// The designer's pieces, their settings and choices are shown through
// designer.tr(); effect names and the clock and date samples are not checked.
test("every designer piece is a known line", () => {
  const D = {};
  const src = fs.readFileSync(path.join(root, "Designer.js"), "utf8").replace(/^\.pragma library\s*/, "").replace(/^\.import .*$/gm, "");
  vm.runInNewContext(src + "\nthis.KINDS = KINDS; this.GROUPS = GROUPS;", D);
  const keys = new Set(Object.keys(U.TEXT.de).map((k) => k.toLowerCase()));
  const texts = [...D.GROUPS];
  for (const k of Object.values(D.KINDS)) {
    texts.push(k.name, k.hint);
    for (const f of k.fields || []) {
      texts.push(f.label);
      if (f.key === "effect" || f.key === "format") continue;
      for (const o of f.options || []) if (/[a-z]/i.test(o.name)) texts.push(o.name);
    }
  }
  for (const t of texts) assert.ok(keys.has(String(t).toLowerCase()), `Designer.js: "${t}" has no translation`);
});

test("explorer lines keep their placeholders and capitals", () => {
  assert.equal(U.tr("de", "LOCK SCREEN EXPLORER"), "SPERRBILDSCHIRM-EXPLORER");
  assert.equal(U.tr("da", "%1 starred with F"), "%1 markeret med F");
  assert.equal(U.tr("fr", "Esc or ? closes this"), "Échap ou ? ferme ceci");
  assert.equal(U.tr("es", "min, Enter"), "min, Intro");
  assert.equal(U.tr("en", "Settings"), "Settings");
  assert.equal(U.tr("de", "LAYERS  ·  TOP FIRST"), "EBENEN  ·  OBERSTE ZUERST");
  assert.equal(U.tr("de", "Back  Esc"), "Zurück  Esc");
  assert.equal(U.tr("de", "Back"), "Nach hinten");
});

test("locales map to a language", () => {
  assert.equal(S.fromLocale("de_DE.UTF-8"), "de");
  assert.equal(S.fromLocale("pt_BR"), "pt");
  assert.equal(S.fromLocale("nn_NO"), "nb");
  assert.equal(S.fromLocale("ko_KR.UTF-8"), "ko");
  assert.equal(S.fromLocale("C"), "en");
  assert.equal(S.fromLocale("ja_JP.UTF-8"), "en");
});

test("every language maps from its locale and back", () => {
  for (const lang of S.LANGUAGES) {
    assert.equal(S.fromLocale(lang.locale), lang.id);
    assert.equal(S.localeName(lang.id), lang.locale);
  }
  assert.equal(S.localeName("xx"), "en_US");
});

test("mixed case is translated as written, and nothing gives nothing", () => {
  assert.equal(S.tr("de", "LoCkEd"), S.TEXT.de.Locked);
  assert.equal(S.tr("de", "LOCKED"), S.TEXT.de.Locked.toUpperCase());
  assert.equal(S.tr("de", "locked"), S.TEXT.de.Locked.toLowerCase());
  assert.equal(S.tr("de", null), "");
  assert.equal(S.tr("de", undefined), "");
  assert.equal(S.tr("xx", "Locked"), "Locked");
});

test("a table entry may start with a digit or be one letter long", () => {
  const lookup = S.makeLookup({ de: { "2 keys": "2 Schlüssel", "x": "y" } });
  assert.equal(S.trWith(lookup, "de", "2 keys"), "2 Schlüssel");
  assert.equal(S.trWith(lookup, "de", "x"), "y");
  assert.equal(S.trWith(lookup, "de", "x  ·  2 keys"), "y  ·  2 Schlüssel");
});
