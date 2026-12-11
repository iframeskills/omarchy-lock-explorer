const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");

const root = path.join(__dirname, "..");
const bash = ["/usr/bin/bash", "/bin/bash"].find((file) => fs.existsSync(file));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lock-explorer-scans-"));
const toolLog = path.join(scratch, "tools.log");
const tools = path.join(scratch, "bin");

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

fs.mkdirSync(tools);
for (const tool of ["awk", "basename", "cat", "cut", "find", "grep", "head", "mkdir", "sed", "stat", "tr"]) {
  const real = spawnSync(bash, ["-c", `PATH=/usr/bin:/bin type -P ${tool}`]).stdout.toString().trim();
  fs.writeFileSync(path.join(tools, tool), `#!${bash}\necho ${tool} >> "${toolLog}"\nexec ${real} "$@"\n`, { mode: 0o755 });
}

function folder(name, files) {
  const dir = path.join(scratch, name);
  fs.mkdirSync(dir);
  for (const [file, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), content);
  return dir;
}

function scan(script, dir) {
  fs.writeFileSync(toolLog, "");
  const run = spawnSync(bash, [path.join(root, "extras", script), dir], { env: { PATH: tools, LANG: "C.UTF-8" }, timeout: 10000 });
  assert.equal(run.status, 0, run.stderr.toString());
  return {
    lines: run.stdout.toString().split("\n").slice(0, -1).map((line) => line.replace(`${dir}/`, "")),
    tools: fs.readFileSync(toolLog, "utf8").split("\n").filter(Boolean),
  };
}

test("the design scan tells clip designs, designer designs and plain designs apart", () => {
  const dir = folder("designs", {
    "Clip.qml": '// note\nClipDesign { clipName: "storm 2.mp4" }\nClipDesign { clipName: "other.mp4" }\n',
    "Unnamed.qml": "ClipDesign { }\n",
    "Empty name.qml": 'ClipDesign { clipName: "" }\nText { property string clipName: "late.mp4" }\n',
    "Made.qml": "// designer:1:e30=\nDesignBase { }\n",
    "Both.qml": "// designer:1:e30=\nClipDesign { }",
    "Plain=x.qml": "DesignBase { }\n",
    "Blank.qml": "",
    "notes.txt": "ClipDesign",
  });
  fs.mkdirSync(path.join(dir, "Folder.qml"));
  fs.symlinkSync(path.join(dir, "Made.qml"), path.join(dir, "Linked.qml"));
  fs.symlinkSync(path.join(dir, "missing"), path.join(dir, "Dangling.qml"));
  assert.deepEqual(scan("list-designs.sh", dir).lines.sort(), [
    "Blank.qml",
    "Both.qml\tclip",
    "Clip.qml\tclip\tstorm 2.mp4",
    "Empty name.qml\tclip",
    "Linked.qml\tdesigner",
    "Made.qml\tdesigner",
    "Plain=x.qml",
    "Unnamed.qml\tclip",
  ]);
});

test("the component scan takes plain files of at most 64 KiB and keeps each on one line", () => {
  const atCap = `"${"x".repeat(65534)}"`;
  const dir = folder("components", {
    "card.json": '{"name":"Card",\n"nodes":[]}\n',
    "accents.json": '{"name":"Café"}',
    "backslash.json": '{"name":"a\\\\n%s"}',
    "empty.json": "",
    "fits.json": atCap,
    "large.json": `${atCap} `,
    "notes.txt": "{}",
  });
  fs.symlinkSync(path.join(dir, "card.json"), path.join(dir, "linked.json"));
  assert.equal(spawnSync("mkfifo", [path.join(dir, "pipe.json")]).status, 0);
  assert.deepEqual(scan("list-components.sh", dir).lines.sort(), [
    'accents\t{"name":"Café"}',
    'backslash\t{"name":"a\\\\n%s"}',
    'card\t{"name":"Card","nodes":[]}',
    "empty\t",
    `fits\t${atCap}`,
  ]);
});

test("the scans of a missing or empty folder list nothing", () => {
  const missing = path.join(scratch, "not", "there");
  assert.deepEqual(scan("list-designs.sh", missing).lines, []);
  assert.equal(fs.existsSync(missing), false);
  assert.deepEqual(scan("list-components.sh", missing).lines, []);
  assert.ok(fs.statSync(missing).isDirectory(), "the component folder is created for the designer to save into");
  assert.deepEqual(scan("list-components.sh", missing).lines, []);
});

test("a folder scan starts no process per file", () => {
  const many = (extension, content) => Object.fromEntries(Array.from({ length: 40 }, (_, at) => [`item${at}${extension}`, content]));
  const designs = scan("list-designs.sh", folder("many-designs", many(".qml", "DesignBase { }\n")));
  assert.equal(designs.lines.length, 40);
  assert.deepEqual(designs.tools, ["awk"]);
  const components = scan("list-components.sh", folder("many-components", many(".json", '{"nodes":[]}\n')));
  assert.equal(components.lines.length, 40);
  assert.deepEqual(components.tools, []);
});

test("the service lists designs and components with these scans", () => {
  const source = fs.readFileSync(path.join(root, "ServiceDesignFiles.qml"), "utf8");
  assert.ok(source.includes('command: ["bash", root.pluginDir + "/extras/list-designs.sh", root.userDesignsDir]'));
  assert.ok(source.includes('command: ["bash", root.pluginDir + "/extras/list-components.sh", root.componentsDir]'));
});
