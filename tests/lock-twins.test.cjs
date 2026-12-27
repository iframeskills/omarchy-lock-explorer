// A boot layout's lock design twin shares its name with lock-designs/<name>.qml,
// which may be a design of the user's own. The rule, from the fix for boot
// previews overwriting personal designs: a preview refresh never writes or
// deletes a lock design; saving a layout replaces, and removing it deletes,
// the same-name lock design only when that is an unchanged twin, also when a
// design is written there while the save or removal runs; a new layout or
// lock design takes a name, and a design id, that neither folder uses.
//
// Bounded check: every kind of file found at lock-designs/desk.qml, times
// every operation, run on the real scripts; then every write and removal with
// a design written between its check and its commit.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, describe, test } = require("node:test");
const { desktopCommands, offscreenService, quickshellSkip, runProbe, standInSessionLock, stepLimitMs } = require("./quickshell-probe.cjs");

const root = path.join(__dirname, "..");
const bash = ["/usr/bin/bash", "/bin/bash"].find((file) => fs.existsSync(file));
const python = spawnSync(bash, ["-c", "type -P python3"]).stdout.toString().trim();
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lock-explorer-twins-"));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const fixtures = path.join(__dirname, "fixtures", "lock-twins");
const layout = fs.readFileSync(path.join(fixtures, "desk.conf"), "utf8");
// What genlock.sh wrote for desk.conf in 1da01bd, before twins carried a mark.
const oldTwin = fs.readFileSync(path.join(fixtures, "desk-1da01bd.qml"), "utf8");
const handWritten = 'import QtQuick\nimport qs.Commons\n\n// My own desk design.\nRectangle { color: "#123456" }\n';
const movedLayout = layout.replace("title = Desk", "title = Moved");
const template = fs.readFileSync(path.join(root, "plymouth/custom/template.conf"), "utf8");
const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");

function write(file, content, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
  fs.writeFileSync(file, content, { mode });
}

const scripts = ["plymouth/previews.sh", "plymouth/common.sh", "plymouth/custom/genlock.sh", "plymouth/custom/generate.sh", "extras/safe-paths.sh", "extras/safe-paths.py"];
let places = 0;

// A home with desk.conf, the picture tools as stand-ins, and a python3 that
// can write a file just before safe-paths.py makes one write or removal: the
// moment between a script's check and its commit.
function setUp() {
  const dir = path.join(scratch, String(places++));
  const app = path.join(dir, "app");
  for (const file of scripts) write(path.join(app, file), fs.readFileSync(path.join(root, file)));
  write(path.join(dir, "bin/magick"), `#!${bash}\nout="\${@: -1}"; echo image > "\${out#png:}"\n`, 0o755);
  write(path.join(dir, "bin/fc-match"), `#!${bash}\necho mono\n`, 0o755);
  write(path.join(dir, "bin/python3"), `#!${bash}
if [[ -n \${MEANWHILE_FILE:-} && $2 == "$MEANWHILE_ACTION" && $4 == "$MEANWHILE_NAME" && ! -e $MEANWHILE_FILE.done ]]; then
  : > "$MEANWHILE_FILE.done"; printf %s "$MEANWHILE_TEXT" > "$MEANWHILE_FILE"
  [[ -z \${MEANWHILE_RUN:-} ]] || "$MEANWHILE_RUN"
fi
exec ${python} "$@"
`, 0o755);
  const home = path.join(dir, "home");
  write(path.join(home, ".local/state/omarchy/current/theme/colors.toml"), 'background = "#101010"\nforeground = "#f0f0f0"\naccent = "#80a0c0"\n');
  write(path.join(home, ".local/state/omarchy/current/theme.name"), "night\n");
  write(path.join(home, ".config/omarchy/boot-designs/desk.conf"), layout);
  const designs = path.join(home, ".config/omarchy/lock-designs");
  const layouts = path.join(home, ".config/omarchy/boot-designs");
  const run = (args, { input = "", meanwhile, script = "plymouth/custom/genlock.sh", status = 0 } = {}) => {
    const hook = meanwhile ? { MEANWHILE_ACTION: meanwhile.action, MEANWHILE_NAME: meanwhile.name, MEANWHILE_FILE: meanwhile.file, MEANWHILE_TEXT: meanwhile.text, MEANWHILE_RUN: meanwhile.run ?? "" } : {};
    const result = spawnSync(bash, script.startsWith("-c") ? args : [path.join(app, script), ...args], {
      input, encoding: "utf8", timeout: 15000,
      env: { PATH: `${path.join(dir, "bin")}:${process.env.PATH}`, LANG: "C.UTF-8", HOME: home, USER: "sam", TMPDIR: dir, ...hook },
    });
    assert.equal(result.status, status, `${args.join(" ")}: ${result.stderr}`);
    if (meanwhile) assert.ok(fs.existsSync(`${meanwhile.file}.done`), `nothing ran ${meanwhile.action} ${meanwhile.name}`);
    return result.stdout;
  };
  return { dir, app, home, run, designs, layouts, twin: path.join(designs, "desk.qml"), conf: path.join(layouts, "desk.conf"), previews: path.join(home, ".local/state/omarchy/lock-explorer-boot-previews") };
}

const saveTwin = (p, name, text) => p.run(["save", name], { input: text });
function editedTwin(name, text = layout) {
  const p = setUp();
  saveTwin(p, name, text);
  return `${fs.readFileSync(path.join(p.designs, `${name}.qml`), "utf8")}// my change\n`;
}

// What sits at lock-designs/desk.qml before the operation, and what each
// operation must leave there.
const states = [
  { name: "no lock design", make: () => {}, save: "replaced", remove: "absent" },
  { name: "a design of the user's own", make: (p) => write(p.twin, handWritten), save: "kept", remove: "kept" },
  { name: "an unchanged twin", make: (p) => saveTwin(p, "desk", layout), save: "replaced", remove: "absent" },
  { name: "an edited twin", make: (p) => write(p.twin, editedTwin("desk")), save: "kept", remove: "kept" },
  { name: "the twin of another layout", make: (p) => { saveTwin(p, "other", layout); fs.renameSync(path.join(p.designs, "other.qml"), p.twin); }, save: "kept", remove: "kept" },
  { name: "an unchanged twin from 1da01bd", make: (p) => write(p.twin, oldTwin), save: "replaced", remove: "absent" },
  { name: "an edited twin from 1da01bd", make: (p) => write(p.twin, oldTwin.replace('placeholder: "Password"', 'placeholder: "Passphrase"')), save: "kept", remove: "kept" },
  { name: "a link", make: (p) => { write(path.join(p.dir, "elsewhere.qml"), oldTwin); fs.mkdirSync(p.designs, { recursive: true }); fs.symlinkSync(path.join(p.dir, "elsewhere.qml"), p.twin); }, save: "kept", remove: "kept" },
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
      p.run([], { script: "plymouth/previews.sh" });
      leaves(p, before, "kept");
      assert.ok(fs.existsSync(path.join(p.previews, "custom-desk-lock-night.png")));
      write(path.join(p.home, ".local/state/omarchy/current/theme.name"), "day\n");
      p.run([], { script: "plymouth/previews.sh" });
      leaves(p, before, "kept");
      assert.deepEqual(fs.readdirSync(p.previews).filter((name) => name.startsWith("custom-desk-lock-")), ["custom-desk-lock-day.png"]);
    });

    test(`${state.name}: saving the layout ${state.save === "kept" ? "keeps the design" : "writes the twin"}`, () => {
      const p = setUp();
      state.make(p);
      const before = snapshot(p.twin);
      saveTwin(p, "desk", movedLayout);
      assert.equal(fs.readFileSync(p.conf, "utf8"), movedLayout);
      leaves(p, before, state.save);
    });

    test(`${state.name}: removing the layout ${state.remove === "kept" ? "keeps the design" : "leaves no twin"}`, () => {
      const p = setUp();
      state.make(p);
      const before = snapshot(p.twin);
      p.run(["remove", "desk"]);
      assert.equal(fs.existsSync(p.conf), false);
      leaves(p, before, state.remove);
    });
  }

  test("a twin stays unchanged over a save that changes nothing, so the next save still follows the layout", () => {
    const p = setUp();
    saveTwin(p, "desk", layout);
    saveTwin(p, "desk", layout);
    saveTwin(p, "desk", movedLayout);
    assert.match(snapshot(p.twin), /text: "Moved"/);
  });
});

describe("a design written while a save or a removal runs", () => {
  const cases = [
    { name: "over an unchanged twin, during a save", make: (p) => saveTwin(p, "desk", layout), run: (p, meanwhile) => p.run(["save", "desk"], { input: movedLayout, meanwhile }), action: "put" },
    { name: "where no twin was, during a save", make: () => {}, run: (p, meanwhile) => p.run(["save", "desk"], { input: movedLayout, meanwhile }), action: "put" },
    { name: "over an unchanged twin from 1da01bd, during a save", make: (p) => write(p.twin, oldTwin), run: (p, meanwhile) => p.run(["save", "desk"], { input: movedLayout, meanwhile }), action: "put" },
    { name: "over an unchanged twin, during a removal", make: (p) => saveTwin(p, "desk", layout), run: (p, meanwhile) => p.run(["remove", "desk"], { meanwhile }), action: "drop" },
  ];
  for (const { name, make, run, action } of cases) {
    test(`${name}, is kept`, () => {
      const p = setUp();
      make(p);
      run(p, { action, name: "desk.qml", file: p.twin, text: handWritten });
      assert.equal(snapshot(p.twin), handWritten);
    });
  }

  test("a layout written under the new layout's name meanwhile is kept, and the new one takes the next name", () => {
    const p = setUp();
    const mine = path.join(p.layouts, "my-boot.conf");
    assert.equal(p.run(["create", path.join(root, "plymouth/custom/template.conf")], { meanwhile: { action: "put", name: "my-boot.conf", file: mine, text: layout } }).trim(), "my-boot-2");
    assert.equal(fs.readFileSync(mine, "utf8"), layout);
    assert.equal(fs.readFileSync(path.join(p.layouts, "my-boot-2.conf"), "utf8"), template);
  });

  test("a lock design written under the new layout's name meanwhile is kept, and the new layout and its twin take the next name", () => {
    const p = setUp();
    const mine = path.join(p.designs, "my-boot.qml");
    assert.equal(p.run(["create", path.join(root, "plymouth/custom/template.conf")], { meanwhile: { action: "put", name: "my-boot.qml", file: mine, text: handWritten } }).trim(), "my-boot-2");
    assert.equal(fs.readFileSync(mine, "utf8"), handWritten);
    assert.equal(fs.existsSync(path.join(p.layouts, "my-boot.conf")), false, "the first layout was left without its twin");
    assert.equal(fs.readFileSync(path.join(p.layouts, "my-boot-2.conf"), "utf8"), template);
    assert.match(fs.readFileSync(path.join(p.designs, "my-boot-2.qml"), "utf8"), /^\/\/ lock-explorer twin of boot-designs\/my-boot-2\.conf sha256:/);
  });

  test("two writers picking a name at once never give two files one design id", () => {
    const p = setUp();
    write(path.join(p.dir, "mylayout.mp4"), "clip");
    const clip = qmlScript("ServiceMedia.qml", "clipDesignScript");
    const clipArgs = [path.join(p.app, "extras/safe-paths.sh"), path.join(p.dir, "mylayout.mp4"), path.join(p.home, ".config/omarchy/lock-videos"), p.designs, 'import "../designs"'];
    // Run by the first writer's write, which holds the name: the second must
    // be seen waiting for it in /proc/locks, then is stopped.
    const second = path.join(p.dir, "second");
    const quote = (text) => `'${text.replaceAll("'", "'\\''")}'`;
    write(`${second}.sh`, clip);
    write(second, `#!${bash}
setsid ${bash} -c "$(cat ${quote(second + ".sh")})" ${clipArgs.map(quote).join(" ")} >${quote(second + ".out")} 2>&1 &
writer=$!
inode=$(stat -c %i ${quote(p.designs)})
verdict=never
for _ in $(seq 100); do
  if grep -q -- "-> FLOCK.*:$inode " /proc/locks; then verdict=waited; break; fi
  sleep 0.1
done
kill -- -$writer
wait $writer 2>/dev/null
echo $verdict > ${quote(second + ".status")}
`, 0o755);
    const designer = qmlScript("ServiceDesignFiles.qml", "designerCreateScript");
    p.run(["-c", designer, path.join(p.app, "extras/safe-paths.sh"), p.designs, "// designer:1:{}\nimport QtQuick\nItem {}\n"],
      { script: "-c", meanwhile: { action: "put", name: "MyLayout.qml", file: path.join(p.dir, "unused"), text: "", run: second } });
    assert.equal(fs.readFileSync(`${second}.status`, "utf8").trim(), "waited", "the second writer was never seen waiting for the first one's name");
    assert.deepEqual(fs.readdirSync(p.designs).filter((f) => f.endsWith(".qml")), ["MyLayout.qml"]);
    p.run(["-c", clip, ...clipArgs], { script: "-c" });
    assert.deepEqual(fs.readdirSync(p.designs).filter((f) => f.endsWith(".qml")).sort(), ["MyLayout.qml", "mylayout2.qml"]);
  });

  // The three lock design writers are bash bodies inside QML strings.
  const qmlScript = (file, property) => fs.readFileSync(path.join(root, file), "utf8")
    .split(`readonly property string ${property}: '\n`)[1].split("\n'")[0].replaceAll("\\'", "'").replaceAll("\\\\", "\\");
  const writers = [
    { name: "a copied design", first: "MyDesign", script: qmlScript("ServiceDesignFiles.qml", "customizeScript"),
      args: (p) => [path.join(root, "extras/lock-designs/MyDesign.qml"), p.designs, "MyDesign", "", "new"] },
    { name: "a designer design", first: "MyLayout", script: qmlScript("ServiceDesignFiles.qml", "designerCreateScript"),
      args: (p) => [p.designs, "// designer:1:{}\nimport QtQuick\nItem {}\n"] },
    { name: "a clip design", first: "Tour", script: qmlScript("ServiceMedia.qml", "clipDesignScript"),
      args: (p) => { write(path.join(p.dir, "Tour.mp4"), "clip"); return [path.join(p.dir, "Tour.mp4"), path.join(p.home, ".config/omarchy/lock-videos"), p.designs, 'import "../designs"']; } },
  ];
  for (const { name, first, script, args } of writers) {
    test(`${name} skips names a layout or a design id uses, and a design written meanwhile`, () => {
      const p = setUp();
      write(path.join(p.layouts, `${first.toLowerCase()}.conf`), layout);
      const mine = path.join(p.designs, `${first}2.qml`);
      const out = p.run(["-c", script, path.join(p.app, "extras/safe-paths.sh"), ...args(p)],
        { script: "-c", meanwhile: { action: "put", name: `${first}2.qml`, file: mine, text: handWritten } });
      assert.equal(out.trim().split("\t")[0], path.join(p.designs, `${first}3.qml`));
      assert.equal(fs.readFileSync(mine, "utf8"), handWritten);
      assert.equal(fs.existsSync(path.join(p.designs, `${first}.qml`)), false);
    });
  }
});

describe("a lock design beside a layout", () => {
  test("under another file name with the layout's design id gets no twin beside it", () => {
    const p = setUp();
    write(path.join(p.designs, "Desk.qml"), handWritten);
    saveTwin(p, "desk", movedLayout);
    assert.equal(fs.readFileSync(p.conf, "utf8"), movedLayout);
    assert.deepEqual(fs.readdirSync(p.designs), ["Desk.qml"]);
    assert.equal(fs.readFileSync(path.join(p.designs, "Desk.qml"), "utf8"), handWritten);
  });

  test("that cannot be read is kept, and the layout is still saved and removed", () => {
    const p = setUp();
    write(p.twin, handWritten, 0o000);
    saveTwin(p, "desk", movedLayout);
    assert.equal(fs.readFileSync(p.conf, "utf8"), movedLayout);
    p.run(["remove", "desk"]);
    assert.equal(fs.existsSync(p.conf), false);
    fs.chmodSync(p.twin, 0o644);
    assert.equal(fs.readFileSync(p.twin, "utf8"), handWritten);
  });

  test("a twin that cannot be written fails the save instead of reporting a kept design", () => {
    const p = setUp();
    fs.mkdirSync(p.designs, { mode: 0o755 });
    fs.chmodSync(p.designs, 0o555);
    const out = p.run(["save", "desk"], { input: movedLayout, status: 1 });
    fs.chmodSync(p.designs, 0o755);
    assert.doesNotMatch(out, /twin (kept|written)/);
    assert.equal(fs.existsSync(p.twin), false);
  });
});

describe("a new boot layout", () => {
  test("takes a name and a design id that neither the boot layouts nor the lock designs use, and gets its twin", () => {
    const p = setUp();
    write(path.join(p.designs, "my-boot.qml"), handWritten);
    write(path.join(p.layouts, "my-boot-2.conf"), layout);
    fs.symlinkSync(path.join(p.dir, "nowhere"), path.join(p.designs, "my-boot-3.qml"));
    write(path.join(p.designs, "My_Boot_4.qml"), handWritten);
    assert.equal(p.run(["create", path.join(root, "plymouth/custom/template.conf")]).trim(), "my-boot-5");
    assert.equal(fs.readFileSync(path.join(p.designs, "my-boot.qml"), "utf8"), handWritten);
    assert.equal(fs.readFileSync(path.join(p.layouts, "my-boot-5.conf"), "utf8"), template);
    assert.match(fs.readFileSync(path.join(p.designs, "my-boot-5.qml"), "utf8"), /^\/\/ lock-explorer twin of boot-designs\/my-boot-5\.conf sha256:[0-9a-f]{64}\n/);
  });
});

// The same rule through the service the explorer calls, in a real Quickshell
// with a throwaway home. The picture tools are stand-ins, and the preview
// pass leaves out the built-in boot designs, whose pictures are not at stake.
const pluginId = "io.github.sirjul1337.lock-explorer";
const lookScript = 'cd "$HOME/.config/omarchy" && for f in lock-designs/* boot-designs/*; do [ -f "$f" ] && [ ! -L "$f" ] && printf "%s %s %s\\n" "$f" "$(sha256sum < "$f" | cut -c1-64)" "$(grep -c "text: \\"Moved\\"" "$f")"; done; ls "$HOME/.local/state/omarchy/lock-explorer-boot-previews" | grep -- -lock-';
const serviceProbe = (steps) => `import QtQuick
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
    stdout: StdioCollector { id: lookOut; waitForEnd: true; onStreamFinished: { top.seen.snaps[top.looking] = String(lookOut.text).split("\\n").filter(function(l) { return l.length > 0 }).sort(); top.looking = "" } }
  }
  function snap(name) { looking = name; look.running = true }
  function snapped() { return looking === "" && !look.running }
  function saved(n) { return seen.events.filter(function(e) { return e.indexOf("boot-design-saved=") === 0 }).length >= n }
  property int version: 0
  function refresh() { version = s.bootPreviewsVersion; s.refreshBootPreviews() }
  function refreshed() { return s.bootPreviewsVersion > version && !s.bootPreviewsRunning }
  property var steps: [
    { ready: function() { return s && s.bootCurrentTheme === "night" }, then: function() { s.refreshBootLists() } },
${steps}
    { ready: snapped, then: function() {} },
  ]
  property double stepAt: Date.now()
  Timer {
    interval: 5; repeat: true; running: true
    onTriggered: {
      var step = top.steps[0]
      var stuck = step.ready && !step.ready()
      if (stuck && Date.now() - top.stepAt < ${stepLimitMs}) return
      if (stuck) { top.seen.stuck = { left: top.steps.length, layouts: s ? s.bootCustomDesigns : null, running: s ? s.bootPreviewsRunning : null }; top.steps = [] }
      else { top.steps.shift(); step.then(); top.stepAt = Date.now() }
      if (top.steps.length > 0) return
      stop()
      console.warn("RESULT " + JSON.stringify(top.seen))
    }
  }
}
`;

const previewsApp = path.join(scratch, "previews-app");
for (const file of scripts) write(path.join(previewsApp, file), fs.readFileSync(path.join(root, file)));

function runService(steps, homeFiles) {
  return runProbe(serviceProbe(steps), [
    ...offscreenService,
    ["ServiceDesktop.qml", /readonly property string pluginDir: \{[^}]*\}/, `readonly property string pluginDir: ${JSON.stringify(root)}`],
    ["ServiceBoot.qml", 'root.pluginDir + "/plymouth/previews.sh"', JSON.stringify(path.join(previewsApp, "plymouth/previews.sh"))],
  ], {
    tools: {
      ...Object.fromEntries([...desktopCommands, "pkexec"].map((name) => [name, "#!/bin/sh\nexit 1\n"])),
      magick: '#!/bin/sh\nfor a; do out="$a"; done; echo image > "${out#png:}"\n',
      "fc-match": "#!/bin/sh\necho mono\n",
    },
    files: standInSessionLock,
    home: {
      ".config/omarchy/shell.json": JSON.stringify({ version: 1, plugins: [{ id: pluginId }] }),
      ".local/state/omarchy/current/theme.name": "night\n",
      ".local/state/omarchy/current/theme/colors.toml": 'background = "#101010"\nforeground = "#f0f0f0"\n',
      ...homeFiles,
    },
  });
}

const entry = (file, text, moved = 0) => `${file} ${sha(text)} ${moved}`;

describe("the service", { skip: quickshellSkip, concurrency: 1 }, () => {
  test("refreshes the pictures, also after a theme change, without touching an edited twin or a design of the user's own", async () => {
    const edited = editedTwin("desk");
    const seen = await runService(`
    { ready: function() { return s && s.bootCurrentTheme === "night" && s.bootCustomDesigns.length === 2 }, then: function() { refresh() } },
    { ready: refreshed, then: function() { snap("night") } },
    { ready: snapped, then: function() { theme.setText("day\\n") } },
    { ready: function() { return s.bootCurrentTheme === "day" && !s.bootPreviewsRunning }, then: function() { refresh() } },
    { ready: refreshed, then: function() { snap("day") } },`, {
      ".config/omarchy/boot-designs/desk.conf": layout,
      ".config/omarchy/lock-designs/desk.qml": edited,
      ".config/omarchy/boot-designs/my-boot.conf": layout,
      ".config/omarchy/lock-designs/my-boot.qml": handWritten,
    });
    assert.equal(seen.stuck, undefined, JSON.stringify(seen));
    const files = [entry("boot-designs/desk.conf", layout), entry("boot-designs/my-boot.conf", layout), entry("lock-designs/desk.qml", edited), entry("lock-designs/my-boot.qml", handWritten)];
    for (const theme of ["night", "day"])
      assert.deepEqual(seen.snaps[theme], [...files, `custom-desk-lock-${theme}.png`, `custom-my-boot-lock-${theme}.png`].sort());
  });

  test("saves every edit, follows the layout only in an unchanged twin, removes only that twin, and gives new designs free names and ids", async () => {
    const edited = editedTwin("office");
    const middle = layout.replace("title = Desk", "title = Middle");
    const seen = await runService(`
    { ready: function() { return s && s.bootCustomDesigns.length === 6 }, then: function() {
        s.saveBootDesign("desk", ${JSON.stringify(middle)}); s.saveBootDesign("my-boot", ${JSON.stringify(movedLayout)})
        s.saveBootDesign("desk", ${JSON.stringify(movedLayout)}); s.saveBootDesign("office", ${JSON.stringify(movedLayout)}) } },
    { ready: function() { return saved(4) && !s.bootPreviewsRunning }, then: function() { refresh() } },
    { ready: refreshed, then: function() { snap("saved") } },
    { ready: snapped, then: function() { s.deleteBootItem("custom:my-boot") } },
    { ready: function() { return s.bootCustomDesigns.indexOf("my-boot") === -1 }, then: function() { s.deleteBootItem("custom:desk") } },
    { ready: function() { return s.bootCustomDesigns.indexOf("desk") === -1 }, then: function() { s.deleteBootItem("custom:office") } },
    { ready: function() { return s.bootCustomDesigns.indexOf("office") === -1 && !s.bootPreviewsRunning }, then: function() { snap("removed") } },
    { ready: snapped, then: function() { s.createBootDesign() } },
    { ready: function() { return !!seen.created }, then: function() { s.customizeDesign("new") } },
    { ready: function() { return !!seen.customized }, then: function() { s.createDesignerDesign("// designer:1:{}\\nimport QtQuick\\nItem {}\\n") } },
    { ready: function() { return !!seen.designer }, then: function() { s.createClipDesign(top.home + "/Tour.mp4") } },
    { ready: function() { return !!seen.clip }, then: function() { snap("created") } },`, {
      ".config/omarchy/boot-designs/desk.conf": layout,
      ".config/omarchy/lock-designs/desk.qml": oldTwin,
      ".config/omarchy/boot-designs/my-boot.conf": layout,
      ".config/omarchy/lock-designs/my-boot.qml": handWritten,
      ".config/omarchy/boot-designs/office.conf": layout,
      ".config/omarchy/lock-designs/office.qml": edited,
      ".config/omarchy/lock-designs/My_Boot_2.qml": handWritten,
      ".config/omarchy/boot-designs/mydesign.conf": layout,
      ".config/omarchy/boot-designs/mylayout.conf": layout,
      ".config/omarchy/boot-designs/tour.conf": layout,
      "Tour.mp4": "clip",
    });
    assert.equal(seen.stuck, undefined, JSON.stringify(seen));
    const others = ["mydesign", "mylayout", "tour"].map((name) => entry(`boot-designs/${name}.conf`, layout));
    const mine = [entry("lock-designs/My_Boot_2.qml", handWritten), entry("lock-designs/my-boot.qml", handWritten), entry("lock-designs/office.qml", edited)];
    const twin = seen.snaps.saved.find((line) => line.startsWith("lock-designs/desk.qml "));
    assert.match(twin ?? "", / 1$/, "the saved twin does not show the saved layout");
    assert.deepEqual(seen.snaps.saved, [twin, ...others, ...mine,
      ...["desk", "my-boot", "office"].map((name) => entry(`boot-designs/${name}.conf`, movedLayout)),
      ...["desk", "my-boot", "office", "mydesign", "mylayout", "tour"].map((name) => `custom-${name}-lock-night.png`)].sort());
    assert.deepEqual(seen.snaps.removed, [...others, ...mine, ...["mydesign", "mylayout", "tour"].map((name) => `custom-${name}-lock-night.png`)].sort());
    assert.equal(seen.created, "my-boot-3");
    assert.equal(seen.customized, "MyDesign2.qml");
    assert.equal(seen.designer, "MyLayout2.qml");
    assert.equal(seen.clip, "my-tour2");
    assert.ok(seen.snaps.created.some((line) => line.startsWith("lock-designs/my-boot-3.qml ")), "the new layout has no twin");
    for (const line of mine) assert.ok(seen.snaps.created.includes(line), `${line} changed`);
  });

  test("removes a layout only after its running save and earlier removals, drops its queued save, and keys saves by any valid name", async () => {
    const savedNames = 'seen.events.filter(function(e) { return e.indexOf("boot-design-saved=") === 0 }).map(function(e) { return e.split(" ")[1] })';
    const seen = await runService(`
    { ready: function() { return s && s.bootCustomDesigns.length === 4 }, then: function() {
        s.saveBootDesign("desk", ${JSON.stringify(movedLayout)}); s.saveBootDesign("office", ${JSON.stringify(movedLayout)})
        s.saveBootDesign("__proto__", ${JSON.stringify(layout)}); s.saveBootDesign("hasOwnProperty", ${JSON.stringify(layout)})
        s.deleteBootItem("custom:office"); s.deleteBootItem("custom:hasOwnProperty"); s.deleteBootItem("custom:desk") } },
    { ready: function() { return ${savedNames}.indexOf("__proto__") !== -1 && s.bootCustomDesigns.indexOf("desk") === -1 && s.bootCustomDesigns.indexOf("office") === -1 }, then: function() {
        s.deleteBootItem("custom:extra"); s.deleteBootItem("custom:__proto__") } },
    { ready: function() { return s.bootCustomDesigns.length === 1 }, then: function() { s.saveBootDesign("spare", ${JSON.stringify(layout)}) } },
    { ready: function() { return ${savedNames}.indexOf("spare") !== -1 && !s.bootPreviewsRunning }, then: function() { s.refreshBootLists() } },
    { ready: function() { return s.bootCustomDesigns.length === 2 && !s.bootPreviewsRunning }, then: function() {
        seen.saves = ${savedNames}; snap("saved") } },
    { ready: snapped, then: function() { s.deleteBootItem("custom:spare"); s.deleteBootItem("custom:extra2") } },
    { ready: function() { return s.bootCustomDesigns.length === 0 && !s.bootPreviewsRunning }, then: function() { snap("end") } },`, {
      ".config/omarchy/boot-designs/desk.conf": layout,
      ".config/omarchy/boot-designs/office.conf": layout,
      ".config/omarchy/boot-designs/extra.conf": layout,
      ".config/omarchy/boot-designs/extra2.conf": layout,
    });
    assert.equal(seen.stuck, undefined, JSON.stringify(seen));
    assert.deepEqual(seen.saves, ["desk", "__proto__", "spare"]);
    assert.deepEqual(seen.snaps.saved.filter((line) => !line.endsWith(".png")).map((line) => line.split(" ")[0]),
      ["boot-designs/extra2.conf", "boot-designs/spare.conf", "lock-designs/spare.qml"]);
    assert.deepEqual(seen.snaps.saved.filter((line) => line.endsWith(".png")), ["custom-extra2-lock-night.png", "custom-spare-lock-night.png"]);
    assert.deepEqual(seen.snaps.end, [], JSON.stringify(seen.events));
  });
});
