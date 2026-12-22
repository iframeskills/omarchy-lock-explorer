// A boot layout's lock design twin shares its name with lock-designs/<name>.qml,
// which may be a design of the user's own. The rule, from the fix for boot
// previews overwriting personal designs: a preview refresh never writes or
// deletes a lock design; saving a layout replaces, and removing it deletes,
// the same-name lock design only when that is an unchanged twin; a new layout
// takes a name that neither folder uses.
//
// Bounded check: every kind of file found at lock-designs/desk.qml, times
// every operation, run on the real scripts.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, describe, test } = require("node:test");

const root = path.join(__dirname, "..");
const bash = ["/usr/bin/bash", "/bin/bash"].find((file) => fs.existsSync(file));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lock-explorer-twins-"));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const fixtures = path.join(__dirname, "fixtures", "lock-twins");
const layout = fs.readFileSync(path.join(fixtures, "desk.conf"), "utf8");
// What genlock.sh wrote for desk.conf in 1da01bd, before twins carried a mark.
const oldTwin = fs.readFileSync(path.join(fixtures, "desk-1da01bd.qml"), "utf8");
const handWritten = 'import QtQuick\nimport qs.Commons\n\n// My own desk design.\nRectangle { color: "#123456" }\n';
const movedLayout = layout.replace("title = Desk", "title = Moved");

function write(file, content, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
  fs.writeFileSync(file, content, { mode });
}

let places = 0;
function setUp() {
  const dir = path.join(scratch, String(places++));
  const app = path.join(dir, "app");
  for (const file of ["plymouth/previews.sh", "plymouth/common.sh", "plymouth/custom/genlock.sh", "plymouth/custom/generate.sh", "plymouth/custom/template.conf", "extras/safe-paths.sh", "extras/safe-paths.py"])
    write(path.join(app, file), fs.readFileSync(path.join(root, file)));
  write(path.join(dir, "bin/magick"), `#!${bash}\nout="\${@: -1}"; echo image > "\${out#png:}"\n`, 0o755);
  write(path.join(dir, "bin/fc-match"), `#!${bash}\necho mono\n`, 0o755);
  const home = path.join(dir, "home");
  write(path.join(home, ".local/state/omarchy/current/theme/colors.toml"), 'background = "#101010"\nforeground = "#f0f0f0"\naccent = "#80a0c0"\n');
  write(path.join(home, ".local/state/omarchy/current/theme.name"), "night\n");
  write(path.join(home, ".config/omarchy/boot-designs/desk.conf"), layout);
  const run = (script, args, input = "") => {
    const result = spawnSync(bash, [path.join(app, script), ...args], {
      input, encoding: "utf8", timeout: 15000,
      env: { PATH: `${path.join(dir, "bin")}:${process.env.PATH}`, LANG: "C.UTF-8", HOME: home, USER: "sam", TMPDIR: dir },
    });
    assert.equal(result.status, 0, `${script} ${args.join(" ")}: ${result.stderr}`);
    return result.stdout;
  };
  const twin = path.join(home, ".config/omarchy/lock-designs/desk.qml");
  const previews = path.join(home, ".local/state/omarchy/lock-explorer-boot-previews");
  return { dir, home, run, twin, previews, conf: path.join(home, ".config/omarchy/boot-designs/desk.conf") };
}

// What sits at lock-designs/desk.qml before the operation, and what each
// operation must leave there.
const states = [
  { name: "no lock design", make: () => {}, save: "replaced", remove: "absent" },
  { name: "a design of the user's own", make: (p) => write(p.twin, handWritten), save: "kept", remove: "kept" },
  { name: "an unchanged twin", make: (p) => p.run("plymouth/custom/genlock.sh", ["save", "desk"], layout), save: "replaced", remove: "absent" },
  { name: "an edited twin", make: (p) => { p.run("plymouth/custom/genlock.sh", ["save", "desk"], layout); fs.appendFileSync(p.twin, "// my change\n"); }, save: "kept", remove: "kept" },
  { name: "the twin of another layout", make: (p) => { p.run("plymouth/custom/genlock.sh", ["save", "other"], layout); fs.renameSync(p.twin.replace("desk.qml", "other.qml"), p.twin); }, save: "kept", remove: "kept" },
  { name: "an unchanged twin from 1da01bd", make: (p) => write(p.twin, oldTwin), save: "replaced", remove: "absent" },
  { name: "an edited twin from 1da01bd", make: (p) => write(p.twin, oldTwin.replace('placeholder: "Password"', 'placeholder: "Passphrase"')), save: "kept", remove: "kept" },
  { name: "a link", make: (p) => { write(path.join(p.dir, "elsewhere.qml"), oldTwin); fs.mkdirSync(path.dirname(p.twin), { recursive: true }); fs.symlinkSync(path.join(p.dir, "elsewhere.qml"), p.twin); }, save: "kept", remove: "kept" },
];

function snapshot(file) {
  try {
    const stat = fs.lstatSync(file);
    return stat.isSymbolicLink() ? `link to ${fs.readlinkSync(file)}: ${fs.readFileSync(file, "utf8")}` : fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function leaves(p, before, outcome) {
  const now = snapshot(p.twin);
  if (outcome === "kept") assert.equal(now, before, "the lock design changed");
  if (outcome === "absent") assert.equal(now, null, "the lock design is still there");
  if (outcome === "replaced") {
    assert.match(now ?? "", /text: "Moved"/, "the twin does not follow the saved layout");
    assert.equal(fs.lstatSync(p.twin).isFile(), true);
  }
}

describe("a lock design that shares its name with a boot layout", () => {
  for (const state of states) {
    test(`${state.name}: a preview refresh, also after a theme change, renders the picture and leaves the design alone`, () => {
      const p = setUp();
      state.make(p);
      const before = snapshot(p.twin);
      p.run("plymouth/previews.sh", []);
      leaves(p, before, "kept");
      assert.ok(fs.existsSync(path.join(p.previews, "custom-desk-lock-night.png")));
      write(path.join(p.home, ".local/state/omarchy/current/theme.name"), "day\n");
      p.run("plymouth/previews.sh", []);
      leaves(p, before, "kept");
      assert.deepEqual(fs.readdirSync(p.previews).filter((name) => name.startsWith("custom-desk-lock-")), ["custom-desk-lock-day.png"]);
    });

    test(`${state.name}: saving the layout ${state.save === "kept" ? "keeps the design" : "writes the twin"}`, () => {
      const p = setUp();
      state.make(p);
      const before = snapshot(p.twin);
      p.run("plymouth/custom/genlock.sh", ["save", "desk", path.join(p.previews, "custom-desk-lock-night.png")], movedLayout);
      assert.equal(fs.readFileSync(p.conf, "utf8"), movedLayout);
      leaves(p, before, state.save);
      assert.ok(fs.existsSync(path.join(p.previews, "custom-desk-lock-night.png")));
    });

    test(`${state.name}: removing the layout ${state.remove === "kept" ? "keeps the design" : "leaves no twin"}`, () => {
      const p = setUp();
      state.make(p);
      const before = snapshot(p.twin);
      p.run("plymouth/custom/genlock.sh", ["remove", "desk"]);
      assert.equal(fs.existsSync(p.conf), false);
      leaves(p, before, state.remove);
    });
  }

  test("a twin stays unchanged over a save that changes nothing, so the next save still follows the layout", () => {
    const p = setUp();
    p.run("plymouth/custom/genlock.sh", ["save", "desk"], layout);
    p.run("plymouth/custom/genlock.sh", ["save", "desk"], layout);
    p.run("plymouth/custom/genlock.sh", ["save", "desk"], movedLayout);
    assert.match(snapshot(p.twin), /text: "Moved"/);
  });
});

describe("a new boot layout", () => {
  test("takes a name that neither the boot layouts nor the lock designs use, and gets its twin", () => {
    const p = setUp();
    const lockDesigns = path.join(p.home, ".config/omarchy/lock-designs");
    write(path.join(lockDesigns, "my-boot.qml"), handWritten);
    write(path.join(p.home, ".config/omarchy/boot-designs/my-boot-2.conf"), layout);
    fs.symlinkSync(path.join(p.dir, "nowhere"), path.join(lockDesigns, "my-boot-3.qml"));
    assert.equal(p.run("plymouth/custom/genlock.sh", ["create", path.join(root, "plymouth/custom/template.conf")]).trim(), "my-boot-4");
    assert.equal(fs.readFileSync(path.join(lockDesigns, "my-boot.qml"), "utf8"), handWritten);
    assert.equal(fs.readFileSync(path.join(p.home, ".config/omarchy/boot-designs/my-boot-4.conf"), "utf8"), fs.readFileSync(path.join(root, "plymouth/custom/template.conf"), "utf8"));
    assert.match(fs.readFileSync(path.join(lockDesigns, "my-boot-4.qml"), "utf8"), /^\/\/ lock-explorer twin of boot-designs\/my-boot-4\.conf sha256:[0-9a-f]{64}\n/);
  });
});

// The same rule through the service the explorer calls, in a real Quickshell
// with a throwaway home. Only the picture tools are stand-ins.
const { desktopCommands, offscreenService, quickshellSkip, runProbe, standInSessionLock } = require("./quickshell-probe.cjs");
const pluginId = "io.github.sirjul1337.lock-explorer";
const lookScript = 'cd "$HOME/.config/omarchy" && for f in lock-designs/* boot-designs/*; do [ -f "$f" ] && [ ! -L "$f" ] && printf "%s %s\\n" "$f" "$(sha256sum < "$f" | cut -c1-64)"; done; ls "$HOME/.local/state/omarchy/lock-explorer-boot-previews" | grep -- -lock-';
const serviceProbe = (layoutText, movedText) => `import QtQuick
import Quickshell
import Quickshell.Io
Item {
  id: top
  readonly property string home: Quickshell.env("HOME")
  property var seen: ({ events: [], snaps: {} })
  property string looking: ""
  readonly property var s: service.item
  QtObject { id: host; function updateEntryInline(id, entry) { return true } }
  Loader { id: service; source: "Service.qml"; onLoaded: item.shell = host }
  Connections {
    target: service.item
    function onLastEventChanged() { top.seen.events.push(String(service.item.lastEvent)) }
    function onBootDesignLoaded(name, content) { top.seen.created = name }
    function onDesignCustomized(id, path) { top.seen.customized = path.replace(/.*\\//, "") }
    function onDesignerDesignCreated(id, path) { top.seen.designer = path.replace(/.*\\//, "") }
    function onClipDesignAdded(id) { top.seen.clip = id }
  }
  FileView { id: theme; path: top.home + "/.local/state/omarchy/current/theme.name"; blockWrites: true }
  Process {
    id: look
    command: ["bash", "-c", ${JSON.stringify(lookScript)}]
    stdout: StdioCollector { id: lookOut; waitForEnd: true; onStreamFinished: { top.seen.snaps[top.looking] = String(lookOut.text).split("\\n").filter(function(l) { return l.length > 0 }); top.looking = "" } }
  }
  function snap(name) { looking = name; look.running = true }
  function snapped() { return looking === "" && !look.running }
  function saved(n) { return seen.events.filter(function(e) { return e.indexOf("boot-design-saved=") === 0 }).length >= n }
  property int version: 0
  function refresh() { version = s.bootPreviewsVersion; s.refreshBootPreviews() }
  function refreshed() { return s.bootPreviewsVersion > version && !s.bootPreviewsRunning }
  property var steps: [
    { ready: function() { return s && s.bootCurrentTheme === "night" && s.bootCustomDesigns.length === 5 }, then: function() { refresh() } },
    { ready: refreshed, then: function() { snap("refreshed") } },
    { ready: snapped, then: function() { theme.setText("day\\n") } },
    { ready: function() { return s.bootCurrentTheme === "day" && !s.bootPreviewsRunning }, then: function() { refresh() } },
    { ready: refreshed, then: function() { snap("theme") } },
    { ready: snapped, then: function() { s.saveBootDesign("desk", ${JSON.stringify(movedText)}) } },
    { ready: function() { return saved(1) }, then: function() { s.saveBootDesign("my-boot", ${JSON.stringify(movedText)}) } },
    { ready: function() { return saved(2) }, then: function() { snap("saved") } },
    { ready: snapped, then: function() { s.deleteBootItem("custom:my-boot") } },
    { ready: function() { return s.bootCustomDesigns.indexOf("my-boot") === -1 }, then: function() { s.deleteBootItem("custom:desk") } },
    { ready: function() { return s.bootCustomDesigns.indexOf("desk") === -1 }, then: function() { snap("removed") } },
    { ready: snapped, then: function() { s.createBootDesign() } },
    { ready: function() { return !!seen.created }, then: function() { s.customizeDesign("new") } },
    { ready: function() { return !!seen.customized }, then: function() { s.createDesignerDesign("// designer:1:{}\\nimport QtQuick\\nItem {}\\n") } },
    { ready: function() { return !!seen.designer }, then: function() { s.createClipDesign(top.home + "/tour.mp4") } },
    { ready: function() { return !!seen.clip }, then: function() { snap("created") } },
    { ready: snapped, then: function() {} },
  ]
  property double stepAt: Date.now()
  Timer {
    interval: 5; repeat: true; running: true
    onTriggered: {
      var step = top.steps[0]
      var stuck = step.ready && !step.ready()
      if (stuck && Date.now() - top.stepAt < 15000) return
      if (stuck) { top.seen.stuck = { left: top.steps.length, theme: s ? s.bootCurrentTheme : null, layouts: s ? s.bootCustomDesigns : null, running: s ? s.bootPreviewsRunning : null }; top.steps = [] }
      else { top.steps.shift(); step.then(); top.stepAt = Date.now() }
      if (top.steps.length > 0) return
      stop()
      delete top.seen.events
      console.warn("RESULT " + JSON.stringify(top.seen))
    }
  }
}
`;

const sha = (text) => require("node:crypto").createHash("sha256").update(text).digest("hex");
const pictureTools = {
  magick: '#!/bin/sh\nfor a; do out="$a"; done; echo image > "${out#png:}"\n',
  "fc-match": "#!/bin/sh\necho mono\n",
  ffmpeg: "#!/bin/sh\nexit 1\n",
  ffprobe: "#!/bin/sh\nexit 1\n",
};

describe("the service", { skip: quickshellSkip }, () => {
  test("refreshes, saves, removes and creates designs without touching a lock design of the user's own", async () => {
    const seen = await runProbe(serviceProbe(layout, movedLayout), [
      ...offscreenService,
      ["ServiceDesktop.qml", /readonly property string pluginDir: \{[^}]*\}/, `readonly property string pluginDir: ${JSON.stringify(root)}`],
    ], {
      tools: { ...Object.fromEntries([...desktopCommands, "pkexec"].map((name) => [name, "#!/bin/sh\nexit 1\n"])), ...pictureTools },
      files: standInSessionLock,
      home: {
        ".config/omarchy/shell.json": JSON.stringify({ version: 1, plugins: [{ id: pluginId }] }),
        ".local/state/omarchy/current/theme.name": "night\n",
        ".local/state/omarchy/current/theme/colors.toml": 'background = "#101010"\nforeground = "#f0f0f0"\n',
        ".config/omarchy/boot-designs/desk.conf": layout,
        ".config/omarchy/lock-designs/desk.qml": oldTwin,
        ".config/omarchy/boot-designs/my-boot.conf": layout,
        ".config/omarchy/lock-designs/my-boot.qml": handWritten,
        ".config/omarchy/boot-designs/MyDesign.conf": layout,
        ".config/omarchy/boot-designs/MyLayout.conf": layout,
        ".config/omarchy/boot-designs/tour.conf": layout,
        "tour.mp4": "clip",
      },
    });
    assert.equal(seen.stuck, undefined, `the probe stopped: ${JSON.stringify(seen)}`);
    const mine = `lock-designs/my-boot.qml ${sha(handWritten)}`;
    const old = `lock-designs/desk.qml ${sha(oldTwin)}`;
    const confs = ["MyDesign", "MyLayout", "desk", "my-boot", "tour"].map((name) => `boot-designs/${name}.conf ${sha(layout)}`);
    const pictures = (theme) => ["MyDesign", "MyLayout", "desk", "my-boot", "tour"].map((name) => `custom-${name}-lock-${theme}.png`);
    assert.deepEqual(seen.snaps.refreshed.sort(), [...confs, old, mine, ...pictures("night")].sort());
    assert.deepEqual(seen.snaps.theme.sort(), [...confs, old, mine, ...pictures("day")].sort());
    const savedDesk = seen.snaps.saved.find((line) => line.startsWith("lock-designs/desk.qml "));
    assert.notEqual(savedDesk, old, "saving desk left its unchanged twin behind the layout");
    assert.ok(seen.snaps.saved.includes(mine), "saving my-boot replaced the user's own design");
    assert.ok(seen.snaps.saved.includes(`boot-designs/my-boot.conf ${sha(movedLayout)}`));
    assert.ok(seen.snaps.removed.includes(mine), "removing my-boot deleted the user's own design");
    assert.equal(seen.snaps.removed.some((line) => /^(lock-designs\/desk\.qml|boot-designs\/(desk|my-boot)\.conf) /.test(line)), false);
    assert.equal(seen.created, "my-boot-2");
    assert.ok(seen.snaps.created.some((line) => line.startsWith("lock-designs/my-boot-2.qml ")), "the new layout has no twin");
    assert.equal(seen.customized, "MyDesign2.qml");
    assert.equal(seen.designer, "MyLayout2.qml");
    assert.equal(seen.clip, "my-tour2");
    assert.ok(seen.snaps.created.includes(mine));
  });
});
