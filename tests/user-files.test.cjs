const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, describe, test } = require("node:test");

const root = path.join(__dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lock-explorer-user-files-"));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));
const unreadable = process.getuid() === 0 ? "root can read every file" : false;

let homes = 0;
function setUp(files = {}) {
  const dir = path.join(scratch, String(++homes));
  const home = path.join(dir, "home");
  const bin = path.join(dir, "bin");
  const calls = path.join(dir, "calls");
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const at = (file) => path.join(home, file);
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), content);
  };
  const tool = (name, body) => {
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, name), `#!/bin/bash\necho "${name} $*" >> "${calls}"\n${body}\n`, { mode: 0o755 });
  };
  for (const name of ["omarchy", "omarchy-menu", "omarchy-shell", "pacman", "gtk-update-icon-cache", "update-desktop-database"]) tool(name, "");
  for (const [file, content] of Object.entries(files)) write(file, content);
  const env = { PATH: `${bin}:/usr/bin:/bin`, HOME: home, LANG: "C.UTF-8", OMARCHY_PATH: at("omarchy") };
  const run = (script, ...args) => new Promise((resolve, reject) => {
    const child = spawn("bash", [path.join(root, "extras", script), ...args], { env, stdio: ["ignore", "pipe", "pipe"], timeout: 30000 });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, output: output.replace(/\x1b\[\d+m/g, "") }));
  });
  return { at, env, run, tool, write, read: (file) => fs.readFileSync(at(file), "utf8"),
    calls: () => (fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").split("\n").filter(Boolean) : []) };
}

async function succeeds(running) {
  const { status, output } = await running;
  assert.equal(status, 0, output);
  return output.trim();
}

const menuFile = ".config/omarchy/extensions/omarchy-menu.jsonc";
const launcher = ".local/share/applications/lock-screen-explorer.desktop";
const launcherIcon = ".local/share/icons/hicolor/scalable/apps/lock-screen-explorer.svg";
const menuKey = "style.lockscreen";

function omarchyMenu(text) {
  const plain = text.replace(/^\s*\/\/[^\n]*(\n|$)/gm, "").replace(/,(\s*[}\]])/g, "$1");
  return plain.trim() ? JSON.parse(plain) : {};
}

describe("the launcher and menu entries", { concurrency: true }, () => {
  test("a home without a menu file gets the launcher, its icon and the menu entry, and loses them again", async () => {
    const home = setUp();
    assert.equal(await succeeds(home.run("install.sh", "--status")), "missing");
    await succeeds(home.run("install.sh"));
    assert.equal(await succeeds(home.run("install.sh", "--status")), "installed");
    assert.equal(home.read(launcher), fs.readFileSync(path.join(root, "extras/lock-screen-explorer.desktop"), "utf8"));
    assert.equal(home.read(launcherIcon), fs.readFileSync(path.join(root, "extras/lock-screen-explorer.svg"), "utf8"));
    assert.deepEqual(omarchyMenu(home.read(menuFile)), omarchyMenu(fs.readFileSync(path.join(root, "extras/omarchy-menu.jsonc"), "utf8")));
    assert.ok(home.calls().includes("omarchy-menu refresh"), "the running menu reads the file again");
    await succeeds(home.run("install.sh", "--remove"));
    assert.equal(await succeeds(home.run("install.sh", "--status")), "missing");
    assert.deepEqual([launcher, launcherIcon].filter((file) => fs.existsSync(home.at(file))), []);
    assert.deepEqual(omarchyMenu(home.read(menuFile)), {});
  });

  const menus = {
    "an empty file": "",
    "only a comment": "// nothing {} yet\n",
    "an empty object on one line": "{}",
    "an object on one line": '{ "mine": {"label":"Mine"} }\n',
    "one entry": '{\n  "mine": {"label":"Mine"}\n}\n',
    "a trailing comma": '{\n  "mine": {"label":"Mine"},\n}\n',
    "a last entry that shares its line with the closing brace": '{\n  "first": {"label":"First"},\n  "mine": {"label":"Mine"} }\n',
    "an entry over more lines, between comments with braces": '// { mine\n{\n  "mine": {\n    "label": "Mine"\n  }\n  // the last } entry\n\n}\n// the end }\n',
  };
  for (const [label, menu] of Object.entries(menus)) {
    test(`a menu file with ${label} keeps its own entries`, async () => {
      const home = setUp({ [menuFile]: menu });
      const own = omarchyMenu(menu);
      await succeeds(home.run("install.sh"));
      const { [menuKey]: entry, ...others } = omarchyMenu(home.read(menuFile));
      assert.equal(entry.action, "omarchy-shell lock explore");
      assert.deepEqual(others, own);
      const added = home.read(menuFile);
      assert.match(await succeeds(home.run("install.sh")), /already present/);
      assert.equal(home.read(menuFile), added);
      await succeeds(home.run("install.sh", "--remove"));
      assert.deepEqual(omarchyMenu(home.read(menuFile)), own);
      const comments = (text) => text.split("\n").filter((line) => /^\s*\/\//.test(line));
      assert.deepEqual(comments(home.read(menuFile)), comments(menu));
    });
  }

  test("the entry leaves a file in which the user put other entries after it", async () => {
    const home = setUp();
    await succeeds(home.run("install.sh"));
    home.write(menuFile, home.read(menuFile).replace(/\n}\n$/, ',\n  "a": {"label":"A"},\n  "b": {"label":"B"} }\n'));
    await succeeds(home.run("install.sh", "--remove"));
    assert.deepEqual(omarchyMenu(home.read(menuFile)), { a: { label: "A" }, b: { label: "B" } });
  });

  test("a menu file that is cut off in the middle of a write stays as it is", async () => {
    const home = setUp({ [menuFile]: '{\n  "mine":' });
    const { status, output } = await home.run("install.sh");
    assert.equal(status, 1);
    assert.match(output, /no closing brace/);
    assert.equal(home.read(menuFile), '{\n  "mine":');
  });

  test("a menu file that cannot be read stays as it is, and nothing is installed", { skip: unreadable }, async () => {
    const home = setUp({ [menuFile]: menus["one entry"] });
    fs.chmodSync(home.at(menuFile), 0o000);
    assert.equal((await home.run("install.sh")).status, 1);
    fs.chmodSync(home.at(menuFile), 0o600);
    assert.equal(home.read(menuFile), menus["one entry"]);
    assert.equal(fs.existsSync(home.at(launcher)), false);
  });

  test("a menu file that is a link is refused, and its target stays as it is", async () => {
    const home = setUp({ "dotfiles/menu.jsonc": menus["one entry"] });
    fs.mkdirSync(path.dirname(home.at(menuFile)), { recursive: true });
    fs.symlinkSync(home.at("dotfiles/menu.jsonc"), home.at(menuFile));
    const { status, output } = await home.run("install.sh");
    assert.equal(status, 1);
    assert.match(output, /refusing to edit/);
    assert.equal(home.read("dotfiles/menu.jsonc"), menus["one entry"]);
    assert.equal(fs.existsSync(home.at(launcher)), false);
  });
});

const shellFile = ".config/omarchy/shell.json";
const defaultShell = "omarchy/config/omarchy/shell.json";
const barIcon = { id: "lock-explorer", type: "qml", source: path.join(root, "BarWidget.qml") };

describe("the bar icon", { concurrency: true }, () => {
  const layout = { left: ["menu"], center: [], right: [{ id: "clock", format: "HH:mm" }, "power"] };
  const own = { version: 1, theme: "mine", bar: { position: "bottom", layout }, plugins: ["other"] };

  test("the icon goes to the end of the right section once, and everything else stays", async () => {
    const home = setUp({ [shellFile]: JSON.stringify(own) });
    assert.equal(await succeeds(home.run("bar-icon.sh", "--status")), "missing");
    await succeeds(home.run("bar-icon.sh"));
    await succeeds(home.run("bar-icon.sh"));
    assert.equal(await succeeds(home.run("bar-icon.sh", "--status")), "installed");
    assert.deepEqual(JSON.parse(home.read(shellFile)), { ...own, bar: { ...own.bar, layout: { ...layout, right: [...layout.right, barIcon] } } });
    assert.deepEqual(home.calls(), Array(2).fill("omarchy-shell shell reloadConfig"));
    await succeeds(home.run("bar-icon.sh", "--remove"));
    assert.equal(await succeeds(home.run("bar-icon.sh", "--status")), "missing");
    assert.deepEqual(JSON.parse(home.read(shellFile)), own);
  });

  test("a home without a shell file starts from the defaults of Omarchy", async () => {
    const home = setUp({ [defaultShell]: JSON.stringify(own) });
    await succeeds(home.run("bar-icon.sh", "--remove"));
    assert.equal(fs.existsSync(home.at(shellFile)), false, "nothing to remove writes nothing");
    await succeeds(home.run("bar-icon.sh"));
    assert.deepEqual(JSON.parse(home.read(shellFile)).bar.layout.right, [...layout.right, barIcon]);
    assert.deepEqual(JSON.parse(home.read(defaultShell)), own);
  });

  for (const [label, content] of Object.entries({ "is cut off": '{"bar":', "holds only blank lines": "\n \n" })) {
    test(`a shell file that ${label} is reported and stays as it is`, async () => {
      const home = setUp({ [shellFile]: content });
      assert.equal((await home.run("bar-icon.sh")).status, 1);
      assert.equal(home.read(shellFile), content);
      assert.deepEqual(home.calls(), []);
    });
  }

  test("a shell file that cannot be read stays as it is", { skip: unreadable }, async () => {
    const home = setUp({ [shellFile]: JSON.stringify(own) });
    fs.chmodSync(home.at(shellFile), 0o000);
    const { status, output } = await home.run("bar-icon.sh");
    fs.chmodSync(home.at(shellFile), 0o600);
    assert.equal(status, 1);
    assert.match(output, /could not read/);
    assert.deepEqual(JSON.parse(home.read(shellFile)), own);
  });

  test("a shell file that is a link is refused, and its target stays as it is", async () => {
    const home = setUp({ "dotfiles/shell.json": JSON.stringify(own) });
    fs.mkdirSync(path.dirname(home.at(shellFile)), { recursive: true });
    fs.symlinkSync(home.at("dotfiles/shell.json"), home.at(shellFile));
    assert.equal((await home.run("bar-icon.sh")).status, 1);
    assert.deepEqual(JSON.parse(home.read("dotfiles/shell.json")), own);
  });
});

describe("the doctor", { concurrency: true }, () => {
  const id = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8")).id;
  const copy = ".config/omarchy/plugins/old-copy";
  const backup = ".local/share/omarchy/lock-explorer-backups/old-copy";
  const manifest = JSON.stringify({ id }, null, 2);

  // plugin: null is a home where Omarchy lists no row for this plugin at all.
  function doctor({ plugin = "enabled", stock = "disabled", status = '{"wakeGraceMs": 1}', plugins = [], files = {} } = {}) {
    const home = setUp(files);
    const list = [
      "ID                               STATE     SOURCE      KINDS              NAME",
      plugin && `${id} ${plugin}   third-party service,overlay    Lock Screen Explorer`,
      `omarchy.lock                     ${stock}  first-party service            Lock Screen`,
    ].filter(Boolean);
    home.tool("omarchy", `if [[ "$1 $2" == "plugin list" ]]; then printf '%s\\n' ${list.map((row) => `'${row}'`).join(" ")}; fi`);
    home.tool("omarchy-shell", `if [[ $2 == listPlugins ]]; then echo '${JSON.stringify(plugins)}'; else echo '${status}'; fi`);
    return home;
  }
  const fixes = (output) => output.split("\n").filter((line) => /^ {2}fix /.test(line) && !line.includes("/etc/pam.d/")).map((line) => line.slice(8));

  test("a good install has nothing to fix, and the check writes nothing", async () => {
    const home = doctor();
    const { output } = await home.run("doctor.sh");
    assert.deepEqual(fixes(output), []);
    assert.match(output, /omarchy-shell lock is answered by this plugin/);
    assert.deepEqual(fs.readdirSync(home.at(".")), []);
  });

  const broken = {
    "a disabled plugin without the stock lock": [{ plugin: "disabled" }, /^nothing locks the screen/],
    "a stock lock that is still on": [{ stock: "enabled" }, /^Omarchy's own lock screen is still switched on/],
    "a rival lock plugin": [{ plugins: [{ id: "rival", enabled: true, clonedFrom: "omarchy.lock" }] }, /^another lock screen plugin is enabled too: rival/],
    "a lock that another service answers": [{ status: '{"locked": false}' }, /answered by Omarchy's own lock screen/],
    "a lock that nothing answers": [{ status: "Target not found" }, /^no lock service is loaded/],
    "a second copy of the plugin": [{ files: { [`${copy}/manifest.json`]: manifest } }, /^another copy with the same id/],
  };
  for (const [label, [state, expected]] of Object.entries(broken)) {
    test(`it reports ${label}`, async () => {
      const { status, output } = await doctor(state).run("doctor.sh");
      assert.equal(status, 1);
      assert.ok(fixes(output).some((line) => expected.test(line)), output);
    });
  }

  // A missing install was sent to the upstream plugin this copy is based on,
  // not to the copy the README installs.
  test("a missing install is told to add the copy the README installs", async () => {
    const install = fs.readFileSync(path.join(root, "README.md"), "utf8").match(/^omarchy plugin add \S+ --enable$/m);
    assert.ok(install, "README.md has an omarchy plugin add line");
    const { status, output } = await doctor({ plugin: null }).run("doctor.sh");
    assert.equal(status, 1);
    const lines = output.split("\n");
    const missing = lines.findIndex((line) => /^ {2}fix {3}the plugin is not installed/.test(line));
    assert.notEqual(missing, -1, output);
    assert.equal(lines[missing + 1].trim(), install[0]);
  });

  test("--fix moves only a second copy, with all its files, out of the plugins folder", async () => {
    const other = ".config/omarchy/plugins/other/manifest.json";
    const home = doctor({ files: { [`${copy}/manifest.json`]: manifest, [`${copy}/mine.qml`]: "Item {}\n", [other]: '{"id": "other"}' } });
    await home.run("doctor.sh");
    assert.ok(fs.existsSync(home.at(copy)), "without --fix the copy stays");
    const { output } = await home.run("doctor.sh", "--fix");
    assert.match(output, /moved .*old-copy to /);
    assert.equal(fs.existsSync(home.at(copy)), false);
    assert.equal(home.read(`${backup}/mine.qml`), "Item {}\n");
    assert.ok(fs.existsSync(home.at(other)));
  });

  test("--fix never replaces an earlier backup", async () => {
    const home = doctor({ files: { [`${copy}/manifest.json`]: manifest, [`${backup}/mine.qml`]: "earlier\n" } });
    const { status, output } = await home.run("doctor.sh", "--fix");
    assert.equal(status, 1);
    assert.match(output, /already exists/);
    assert.ok(fs.existsSync(home.at(`${copy}/manifest.json`)));
    assert.equal(home.read(`${backup}/mine.qml`), "earlier\n");
  });

  test("--fix switches the stock lock on only when nothing locks the screen", async () => {
    const enable = "omarchy plugin enable omarchy.lock";
    const unlocked = doctor({ plugin: "disabled" });
    await unlocked.run("doctor.sh");
    assert.equal(unlocked.calls().includes(enable), false, "without --fix nothing changes");
    await unlocked.run("doctor.sh", "--fix");
    assert.ok(unlocked.calls().includes(enable));
    const locked = doctor();
    await locked.run("doctor.sh", "--fix");
    assert.equal(locked.calls().includes(enable), false);
  });
});

test("an unknown option is refused and changes nothing", async () => {
  for (const script of ["install.sh", "bar-icon.sh", "doctor.sh"]) {
    const home = setUp();
    const { status, output } = await home.run(script, "--wrong");
    assert.equal(status, 2, output);
    assert.match(output, /^usage: /);
    assert.deepEqual(fs.readdirSync(home.at(".")), []);
  }
});
