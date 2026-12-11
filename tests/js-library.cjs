const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadLibrary(file) {
  const context = {};
  const source = fs.readFileSync(file, "utf8").replace(/^\.pragma library\s*/, "").replace(/^\.import "([^"]+)" as (\w+)\s*$/gm, (_, imported, name) => {
    context[name] = loadLibrary(path.resolve(path.dirname(file), imported));
    return "";
  });
  vm.runInNewContext(source, context);
  return context;
}

module.exports = { loadLibrary };
