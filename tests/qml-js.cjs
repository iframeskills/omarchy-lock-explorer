const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");

/**
 * Loads a QML JavaScript library (`.pragma library`, `.import "x.js" as X`)
 * into its own context, as the QML engine does, and returns that context.
 * Each `.import` is loaded the same way and bound to its alias.
 * @param {string} file path from the repo root, such as "designs/Ttfx.js"
 * @returns {object} the library's globals
 */
function loadQmlJs(file) {
  const full = path.join(root, file);
  const source = fs.readFileSync(full, "utf8");
  const context = vm.createContext({ console });
  for (const m of source.matchAll(/^\.import "([^"]+)" as (\w+)\s*$/gm)) {
    context[m[2]] = loadQmlJs(path.relative(root, path.join(path.dirname(full), m[1])));
  }
  vm.runInContext(source.replace(/^\.(pragma|import) .*$/gm, ""), context, { filename: full });
  return context;
}

/**
 * Copies a value out of a vm context into plain objects of this one, so that
 * deepStrictEqual compares the data and not the context's prototypes.
 * @param {*} value JSON-safe data
 * @returns {*} the same data
 */
function plain(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

/**
 * Rebuilds a value inside a vm context, so that `instanceof Array` in the
 * library holds for it as it does in the one realm of the QML engine.
 * @param {object} context a context from loadQmlJs
 * @param {*} value JSON-safe data
 * @returns {*} the same data, made by the context's own JSON
 */
function inside(context, value) {
  return vm.runInContext("JSON.parse", context)(JSON.stringify(value));
}

module.exports = { loadQmlJs, plain, inside };
