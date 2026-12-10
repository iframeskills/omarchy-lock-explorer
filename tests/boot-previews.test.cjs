const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");

const root = path.join(__dirname, "..");
const bash = ["/usr/bin/bash", "/bin/bash"].find((file) => fs.existsSync(file));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lock-explorer-previews-"));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const parallelRenders = 4;
const toolsOfAnIdlePass = ["dirname", "dirname", "find", "head", "head", "python3", "realpath"];
const cards = ["custom-desk", "custom-desk-lock", "custom-home", "custom-home-lock", "eyes", "stock", "terminal", "theme", "video-my clip.mp4", "video-omarchy-eye.mp4", "video-tour.webm"];
const pngs = (theme, names = cards) => names.map((name) => `${name}-${theme}.png`).sort();

const generator = (name, out = "$1/preview.png") => `#!${bash}
set -eu
echo "start ${name}" >> "$RENDER_LOG"
until [[ -e $RENDER_GATE ]]; do sleep 0.01; done
[[ " $BROKEN " != *" ${name} "* ]] && echo "${name}" > "${out}"
echo "end ${name}" >> "$RENDER_LOG"
`;

function write(file, content, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
  fs.writeFileSync(file, content, { mode });
}

function setUp(name) {
  const dir = path.join(scratch, name);
  const home = path.join(dir, "home");
  const at = (...parts) => path.join(dir, ...parts);
  fs.mkdirSync(path.join(dir, "app", "extras"), { recursive: true });
  fs.mkdirSync(path.join(dir, "app", "plymouth"));
  for (const file of ["plymouth/previews.sh", "extras/safe-paths.sh", "extras/safe-paths.py"])
    fs.copyFileSync(path.join(root, file), at("app", file));
  write(at("app/plymouth/eyes/generate.sh"), fs.readFileSync(path.join(root, "plymouth/eyes/generate.sh"), "utf8"));
  for (const id of ["terminal", "theme"]) write(at("app/plymouth", id, "generate.sh"), generator(id));
  write(at("app/plymouth/custom/generate.sh"), generator("$3"));
  write(at("app/plymouth/cliptwin.sh"), generator("$2 $3"));
  write(at("app/plymouth/custom/genlock.sh"), generator("lock:$2", "$3"));
  for (const tool of ["basename", "dirname", "find", "head", "mktemp", "python3", "realpath", "rm"]) {
    const real = spawnSync(bash, ["-c", `type -P ${tool}`]).stdout.toString().trim();
    write(at("bin", tool), `#!${bash}\necho ${tool} >> "$TOOL_LOG"\nexec ${real} "$@"\n`, 0o755);
  }
  write(at("bin/magick"), `#!${bash}\necho stock > "\${@: -1}"\n`, 0o755);
  write(at("omarchy/default/plymouth/logo.png"), "");
  write(path.join(home, ".local/state/omarchy/current/theme.name"), "night\n");
  for (const clip of ["my clip.mp4", "omarchy-eye.mp4", "tour.webm", "notes.txt"]) write(path.join(home, ".config/omarchy/lock-videos", clip), "");
  for (const conf of ["desk", "home"]) write(path.join(home, ".config/omarchy/boot-designs", `${conf}.conf`), "");
  return { home, gate: at("gate"), log: at("render.log"), toolLog: at("tools.log"), dir, out: path.join(home, ".local/state/omarchy/lock-explorer-boot-previews") };
}

function render(place, { broken = "", whileHeld } = {}) {
  fs.writeFileSync(place.log, "");
  fs.writeFileSync(place.toolLog, "");
  fs.rmSync(place.gate, { force: true });
  if (!whileHeld) fs.writeFileSync(place.gate, "");
  const child = spawn(bash, [path.join(place.dir, "app/plymouth/previews.sh")], {
    env: { PATH: `${path.join(place.dir, "bin")}:${process.env.PATH}`, LANG: "C.UTF-8", HOME: place.home, OMARCHY_PATH: path.join(place.dir, "omarchy"), TMPDIR: place.dir,
      TOOL_LOG: place.toolLog, RENDER_LOG: place.log, RENDER_GATE: place.gate, BROKEN: broken },
    stdio: "ignore",
    timeout: 15000,
  });
  const ended = new Promise((resolve, reject) => child.on("error", reject).on("close", resolve));
  const lines = (file) => fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
  const started = () => lines(place.log).filter((line) => line.startsWith("start ")).map((line) => line.slice(6)).sort();
  return (async () => {
    if (whileHeld) await whileHeld(started).finally(() => fs.writeFileSync(place.gate, ""));
    const status = await ended;
    return { status, started: started(), log: lines(place.log), tools: lines(place.toolLog).sort(), files: fs.readdirSync(place.out).sort() };
  })();
}

test("a new theme renders every boot preview, four at a time", async () => {
  const place = setUp("cold");
  write(path.join(place.out, "eyes-day.png"), "old");
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const timeForOneTooMany = 50;
  const run = await render(place, {
    whileHeld: async (started) => {
      const deadline = Date.now() + 5000;
      while (started().length < parallelRenders && Date.now() < deadline) await pause(5);
      await pause(timeForOneTooMany);
      assert.ok(started().length >= parallelRenders, `only ${started().length} renders ran side by side`);
    },
  });
  assert.equal(run.status, 0);
  assert.deepEqual(run.files, pngs("night"));
  assert.equal(fs.readFileSync(path.join(place.out, "video-my clip.mp4-night.png"), "utf8"), "video:my clip.mp4 my clip.mp4\n");
  assert.equal(fs.readFileSync(path.join(place.out, "custom-desk-night.png"), "utf8"), "custom:desk\n");
  let live = 0;
  let peak = 0;
  for (const line of run.log) peak = Math.max(peak, (live += line.startsWith("start ") ? 1 : -1));
  assert.ok(peak <= parallelRenders, `${peak} renders ran side by side`);
  assert.deepEqual(fs.readdirSync(place.dir).filter((name) => name.startsWith("tmp.")), [], "a staging directory was left behind");
});

test("a built-in clip and the same clip of the user share one render", async () => {
  const place = setUp("twins");
  const cold = await render(place);
  assert.deepEqual(cold.started.filter((name) => name.includes("omarchy-eye.mp4")), ["eyes omarchy-eye.mp4"]);
  const picture = (name) => fs.readFileSync(path.join(place.out, `${name}-night.png`), "utf8");
  assert.equal(picture("video-omarchy-eye.mp4"), picture("eyes"));
  for (const [missing, renderer] of [["eyes", "eyes omarchy-eye.mp4"], ["video-omarchy-eye.mp4", "video:omarchy-eye.mp4 omarchy-eye.mp4"]]) {
    fs.rmSync(path.join(place.out, `${missing}-night.png`));
    const again = await render(place);
    assert.deepEqual(again.started, [renderer]);
    assert.deepEqual(again.files, pngs("night"));
  }
});

test("every built-in clip design names its clip where previews.sh reads it", () => {
  const designs = fs.readFileSync(path.join(root, "Designs.js"), "utf8");
  const clips = [...designs.matchAll(/id: "([a-z]+)".*boot: true.*clipFile: "([^"]+)"/g)];
  assert.ok(clips.length >= 3);
  for (const [, id, clip] of clips)
    assert.match(fs.readFileSync(path.join(root, "plymouth", id, "generate.sh"), "utf8"), new RegExp(`/cliptwin\\.sh".* ${id} ${clip.replaceAll(".", "\\.")}\\n$`));
});

test("a pass with nothing to render starts no tool per preview", async () => {
  const place = setUp("idle");
  assert.deepEqual((await render(place)).files, pngs("night"));
  const idle = await render(place);
  assert.equal(idle.status, 0);
  assert.deepEqual(idle.started, []);
  assert.deepEqual(idle.tools, toolsOfAnIdlePass);
});

test("an edited boot layout renders again, and nothing else does", async () => {
  const place = setUp("edited");
  await render(place);
  const later = new Date(Date.now() + 60000);
  fs.utimesSync(path.join(place.home, ".config/omarchy/boot-designs/desk.conf"), later, later);
  assert.deepEqual((await render(place)).started, ["custom:desk", "lock:desk"]);
});

test("a generator that fails leaves the other previews alone", async () => {
  const run = await render(setUp("broken"), { broken: "terminal" });
  assert.equal(run.status, 0);
  assert.deepEqual(run.files, pngs("night", cards.filter((name) => name !== "terminal")));
});

test("a preview that cannot be written safely fails the pass and follows no link", async () => {
  const place = setUp("linked");
  const victim = path.join(place.home, "victim");
  fs.mkdirSync(place.out, { recursive: true, mode: 0o755 });
  fs.symlinkSync(victim, path.join(place.out, "eyes-night.png"));
  const run = await render(place);
  assert.equal(run.status, 1);
  assert.equal(fs.existsSync(victim), false);
  assert.deepEqual(fs.readdirSync(place.dir).filter((name) => name.startsWith("tmp.")), [], "a staging directory was left behind");
  assert.deepEqual(run.files, pngs("night"));
});
