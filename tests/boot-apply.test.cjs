const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "boot-apply-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const state = path.join(home, ".local/state/omarchy");
  const tmp = path.join(home, "tmp");
  const calls = path.join(home, "calls");
  const bin = path.join(home, "bin");
  for (const dir of [tmp, bin, "terminal", "default/plymouth"]) {
    fs.mkdirSync(path.resolve(home, dir), { recursive: true });
  }
  for (const tool of ["awk", "bash", "dirname", "head", "mkdir", "mktemp", "realpath", "rm", "tar"]) {
    fs.symlinkSync(`/usr/bin/${tool}`, path.join(bin, tool));
  }
  fs.copyFileSync(path.join(__dirname, "../plymouth/apply.sh"), path.join(home, "apply.sh"));
  fs.writeFileSync(path.join(home, "default/plymouth/omarchy.plymouth"), "[Plymouth Theme]\nName=Omarchy\n");
  fs.writeFileSync(path.join(home, "terminal/generate.sh"), 'echo terminal > "$1/design"\n');
  fs.writeFileSync(path.join(home, "guard"), `
pkexec() { echo "$3" >> "$HOME/calls"; return 42; }
mktemp() { echo staging >> "$HOME/work"; command mktemp "$@"; }
`);
  function run(args) {
    const result = spawnSync("/bin/bash", ["apply.sh", ...args], {
      cwd: home, encoding: "utf8",
      env: { HOME: home, TMPDIR: tmp, OMARCHY_PATH: home, BASH_ENV: path.join(home, "guard"), PATH: bin },
    });
    assert.ifError(result.error);
    const work = path.join(home, "work");
    const allocated = fs.existsSync(work);
    if (allocated) fs.unlinkSync(work);
    return { ...result, allocated };
  }
  return { run, state, tmp, calls };
}

test("Boot staging contract: only a bare valid target can request installation", (t) => {
  const { run, state, tmp, calls } = fixture(t);
  const tokens = ["--stage-only", "--stage-onyl", "stock", ""];
  const tails = [...tokens.map(a => [a]), [], ...tokens.flatMap(a => tokens.map(b => [a, b]))];
  const targets = ["stock", "terminal", "--stage-only", "missing", "video:../clip.mp4", "custom:", "snapshot:", ""];
  for (const args of [[], ...targets.flatMap(target => tails.map(tail => [target, ...tail]))]) {
    const label = JSON.stringify(args);
    const { status, stdout, stderr, allocated } = run(args);
    const apply = args.length === 1 && ["stock", "terminal"].includes(args[0]);
    const stage = args.length === 2 && args[0] === "terminal" && args[1] === "--stage-only";
    assert.equal(fs.existsSync(calls), apply, label);
    if (apply) {
      assert.equal(status, 42, label);
      fs.unlinkSync(calls);
    } else if (stage) {
      assert.equal(status, 0, stderr);
      const dir = stdout.trim();
      assert.equal(path.dirname(dir), tmp);
      assert.equal(fs.readFileSync(path.join(dir, "design"), "utf8"), "terminal\n");
      fs.rmSync(dir, { recursive: true });
    } else {
      assert.ok(status > 0, label);
      assert.equal(allocated, false, label);
    }
    assert.equal(fs.existsSync(state), false, label);
    assert.deepEqual(fs.readdirSync(tmp), [], label);
  }
});
