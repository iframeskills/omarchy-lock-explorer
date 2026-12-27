// The project skills are the only instruction files agents load; every byte costs
// tokens on each use, so their total size is held at the trimmed baseline.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const skills = path.join(__dirname, "..", ".claude", "skills");
const budgetBytes = 8100;

test("the project skills stay within the size they were trimmed to", () => {
  const sizes = Object.fromEntries(fs.readdirSync(skills).map((name) => [name, fs.statSync(path.join(skills, name, "SKILL.md")).size]));
  const total = Object.values(sizes).reduce((sum, size) => sum + size, 0);
  assert.ok(total <= budgetBytes, `${total} bytes of SKILL.md against ${budgetBytes}: ${JSON.stringify(sizes)}`);
});
