const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, describe, test } = require("node:test");

const root = path.join(__dirname, "..");
const extras = path.join(root, "extras");
const bash = ["/usr/bin/bash", "/bin/bash"].find((file) => fs.existsSync(file));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lock-explorer-extras-"));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const parallelTools = 8;
const copies = (count) => Array.from({ length: count }, (_, at) => String(at + 10));

function write(file, content, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, { mode });
}

function run(script, { name, bin = path.join(scratch, name, "bin"), env = {} }) {
  const home = path.join(scratch, name, "home");
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  return new Promise((resolve, reject) => {
    const child = spawn(script.endsWith(".py") ? "python3" : bash, [script], {
      env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`, ...env },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 120000,
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, output }));
  });
}

const fakeTool = (body) => `#!/usr/bin/env python3
import json, os, sys, time
files = [arg for arg in sys.argv[1:] if arg.endswith((".qml", ".sh"))]
log = os.environ["TOOL_LOG"]
with open(log, "a") as out:
    out.write(json.dumps(files) + "\\n")
deadline = time.monotonic() + 60
while len(open(log).readlines()) < ${parallelTools}:
    if time.monotonic() > deadline:
        sys.exit("too few processes run together")
    time.sleep(0.005)
${body}
`;

const fakeQmllint = fakeTool(`skipped = os.environ.get("SKIPPED", "none")
if skipped != "crash" or not any("/f10.qml" in name for name in files):
    warnings = lambda name: [{"id": "syntax", "type": "warning", "message": "fixture", "line": 3}] if name.endswith(os.environ.get("BROKEN", "none")) else []
    print(json.dumps({"files": [{"filename": name, "warnings": warnings(name)} for name in files if not name.endswith(skipped)]}))`);
const fakeShellcheck = fakeTool(`if any(name.endswith(os.environ.get("BROKEN", "none")) for name in files):
    sys.exit("fixture finding")`);

function setUp(name, tool, content) {
  const dir = path.join(scratch, name);
  for (const file of ["qml-syntax-check.sh", "qml-syntax-report.py", "security-check.sh"]) {
    fs.mkdirSync(path.join(dir, "app/extras"), { recursive: true });
    fs.copyFileSync(path.join(extras, file), path.join(dir, "app/extras", file));
  }
  write(path.join(dir, "bin", tool), content, 0o755);
  const log = path.join(dir, "tool.log");
  const calls = () => fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return { name, calls, app: path.join(dir, "app"), start: (script, env = {}) => run(path.join(dir, "app/extras", script), { name, env: { TOOL_LOG: log, ...env } }) };
}

function qmlCheck(name) {
  const place = setUp(name, "qmllint", fakeQmllint);
  for (const at of copies(17)) write(path.join(place.app, "designs", `f${at}.qml`), "Item {}\n");
  return place;
}

function securityCheck(name, files = {}) {
  const place = setUp(name, "shellcheck", fakeShellcheck);
  for (const at of copies(parallelTools)) write(path.join(place.app, `s${at}.sh`), "echo hi\n");
  for (const [file, content] of Object.entries(files)) write(path.join(place.app, file), content);
  return place;
}

describe("extras scripts", { concurrency: true }, () => {
  const suites = fs.readdirSync(extras).filter((file) => /^test-.*\.(sh|py)$/.test(file));

  test("the extras suites are found", () => {
    assert.ok(suites.length >= 5, suites.join(", "));
  });

  for (const suite of suites) {
    test(`extras/${suite} passes without a sleep`, async () => {
      const bin = path.join(scratch, suite, "bin");
      write(path.join(bin, "sleep"), `#!${bash}\necho "fixed sleep"\nexit 1\n`, 0o755);
      const { status, output } = await run(path.join(extras, suite), { name: suite, bin });
      assert.equal(status, 0, output);
      assert.doesNotMatch(output, /fixed sleep|^skipping|FAIL/m);
    });
  }

  test("every QML file of the repo parses, and resolves its aliases and the members of other files", async () => {
    const { status, output } = await run(path.join(extras, "qml-syntax-check.sh"), { name: "repo-qml" });
    assert.equal(status, 0, output);
  });

  test("the repo passes the security check", async () => {
    const { status, output } = await run(path.join(extras, "security-check.sh"), { name: "repo-security" });
    assert.equal(status, 0, output);
  });

  test("the QML check reads each file once, with eight processes together", async () => {
    const place = qmlCheck("qml-shards");
    const { status, output } = await place.start("qml-syntax-check.sh");
    assert.equal(status, 0, output);
    assert.match(output, /17 of 17 files reported/);
    assert.equal(place.calls().length, parallelTools);
    assert.deepEqual(place.calls().flat().sort(), copies(17).map((at) => `./designs/f${at}.qml`));
  });

  test("the QML check names a file that will not parse", async () => {
    const { status, output } = await qmlCheck("qml-broken").start("qml-syntax-check.sh", { BROKEN: "f23.qml" });
    assert.equal(status, 1);
    assert.match(output, /\.\/designs\/f23\.qml:3:0: fixture/);
  });

  for (const skipped of ["f23.qml", "crash"]) {
    test(`the QML check fails when qmllint reports too few files (${skipped})`, async () => {
      const { status, output } = await qmlCheck(`qml-${skipped}`).start("qml-syntax-check.sh", { SKIPPED: skipped });
      assert.equal(status, 1);
      assert.match(output, /reported 1[46] of 17 files/);
    });
  }

  test("the security check gives each script to shellcheck once, eight at a time", async () => {
    const place = securityCheck("security-shards");
    const { status, output } = await place.start("security-check.sh");
    assert.equal(status, 0, output);
    assert.deepEqual(place.calls().flat().sort(), [...copies(parallelTools).map((at) => `./s${at}.sh`), "./extras/qml-syntax-check.sh"].sort());
  });

  test("the security check fails on one shellcheck finding", async () => {
    const { status, output } = await securityCheck("security-finding").start("security-check.sh", { BROKEN: "s12.sh" });
    assert.equal(status, 1);
    assert.match(output, /fixture finding/);
  });

  const unsafe = {
    "a variable in a sed program": ["bad.sh", 'sed -i "s/a/$b/" file\n'],
    eval: ["bad.sh", 'eval "$b"\n'],
    "a variable in a bash -c body": ["bad.sh", 'bash -c "echo $b"\n'],
    "a QML value joined into a bash -c body": ["Bad.qml", 'Process { command: ["bash", "-c", "echo " + name] }\n'],
  };
  for (const [label, [file, line]] of Object.entries(unsafe)) {
    test(`the security check refuses ${label}, and accepts it with a reason`, async () => {
      const comment = file.endsWith(".qml") ? "//" : "#";
      const refused = await securityCheck(`refuses ${label}`, { [file]: line }).start("security-check.sh");
      assert.equal(refused.status, 1);
      assert.match(refused.output, new RegExp(`\\./${file}:1:`));
      const accepted = await securityCheck(`accepts ${label}`, { [file]: `${comment} sec-ok: fixture\n${line}` }).start("security-check.sh");
      assert.equal(accepted.status, 0, accepted.output);
    });
  }
});
