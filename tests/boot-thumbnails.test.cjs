const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, describe, test } = require("node:test");

const root = path.join(__dirname, "..");
const bash = ["/usr/bin/bash", "/bin/bash"].find((file) => fs.existsSync(file));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lock-explorer-thumbnails-"));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const at = (...parts) => path.join(scratch, ...parts);
const fastWrite = "-define png:compression-level=1";

function write(file, content, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
  fs.writeFileSync(file, content, { mode });
}

const logged = (name, body) => write(at("bin", name), `#!${bash}\necho "${name} $*" >> "$TOOL_LOG"\n${body}\n`, 0o755);
logged("magick", 'if [[ $1 == identify ]]; then printf 100; else out="${@: -1}"; echo image > "${out#png:}"; fi');
logged("ffmpeg", 'out="${@: -1}"; echo image > "${out/\\%02d/00}"');
logged("ffprobe", "echo 4");
logged("hyprctl", 'echo "[]"');
logged("python3", "echo 1920 1080");
write(at("bin/fc-match"), `#!${bash}\necho mono\n`, 0o755);
write(at("bin/hostname"), `#!${bash}\necho desk\n`, 0o755);
write(at("home/.local/state/omarchy/current/theme/colors.toml"), 'background = "#101010"\nforeground = "#f0f0f0"\naccent = "#80a0c0"\n');
write(at("home/.config/omarchy/lock-videos/omarchy-eye.mp4"), "");
for (const name of ["bullet", "entry", "lock", "logo", "progress_bar"]) write(at("stock/default/plymouth", `${name}.png`), "");
write(at("stock/default/plymouth/omarchy.script"), "Window.SetBackgroundTopColor(0, 0, 0);\n");
write(at("wall.png"), Buffer.from("89504e470d0a1a0a0000000d", "hex"));
write(at("desk.conf"), `background = ${at("wall.png")}\nscanlines = on\ntitle = Desk\nentry = pill\n`);

const realTool = (name) => ["/usr/bin", "/bin"].map((dir) => `${dir}/${name}`).find((file) => fs.existsSync(file));
for (const name of ["awk", "head", "od", "tr", "cut", "sed"]) {
  const real = realTool(name);
  write(at("counted", name), `#!${bash}\necho "${name}" >> "$TEXT_TOOL_LOG"\nexec ${real} "$@"\n`, 0o755);
}
write(at("counted/python3"), `#!${bash}\nexec ${realTool("python3")} "$@"\n`, 0o755);

function runCounted(script, args, input = "") {
  const log = at(`${path.basename(script)}-text-tools.log`);
  fs.writeFileSync(log, "");
  const run = spawnSync(bash, [path.join(root, "plymouth/custom", script), ...args], {
    input, encoding: "utf8",
    env: { PATH: `${at("counted")}:${at("bin")}:${process.env.PATH}`, LANG: "C.UTF-8", HOME: at("home"), USER: "sam", TOOL_LOG: at("counted.log"), TEXT_TOOL_LOG: log, PREVIEW_ONLY: "1" },
  });
  assert.equal(run.status, 0, run.stderr);
  return { stdout: run.stdout.trim(), textTools: fs.readFileSync(log, "utf8").split("\n").filter(Boolean).sort() };
}

function generate(id, previewOnly, args = []) {
  const staging = at(`${id}-${previewOnly}`);
  const log = `${staging}.log`;
  fs.writeFileSync(log, "");
  const run = spawnSync(bash, [path.join(root, "plymouth", id, "generate.sh"), staging, ...args], {
    encoding: "utf8",
    env: { PATH: `${at("bin")}:${process.env.PATH}`, LANG: "C.UTF-8", HOME: at("home"), USER: "sam", OMARCHY_PATH: at("stock"), TOOL_LOG: log, PREVIEW_ONLY: previewOnly },
  });
  assert.equal(run.status, 0, run.stderr);
  const calls = fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
  return { calls, tools: calls.map((line) => line.split(" ")[0]).sort(), files: fs.readdirSync(staging) };
}

const generators = [
  { id: "eyes", previewTools: ["ffmpeg", "magick", "magick"] },
  { id: "terminal", previewTools: ["magick"] },
  { id: "theme", previewTools: ["magick", "magick", "magick"] },
  { id: "custom", args: [at("desk.conf"), "custom:desk"], previewTools: ["magick", "magick", "magick", "magick"], largeImages: ["bg.png"] },
];

describe("boot screen generators", () => {
  for (const { id, args, previewTools, largeImages = [] } of generators) {
    test(`${id} starts only the tools that its thumbnail needs, and writes it fast`, () => {
      const preview = generate(id, "1", args);
      assert.deepEqual(preview.tools, previewTools);
      for (const image of ["preview.png", ...largeImages])
        assert.ok(preview.calls.some((line) => line.includes(fastWrite) && line.endsWith(`/${image}`)), `${image} is not written with ${fastWrite}`);
      assert.ok(!preview.files.includes("omarchy-boot.script"));
    });

    test(`${id} builds the complete boot theme with small images`, () => {
      const full = generate(id, "0", args);
      for (const file of ["preview.png", "design", "omarchy-boot.plymouth", "omarchy-boot.script"])
        assert.ok(full.files.includes(file), `${file} is missing`);
      assert.deepEqual(full.calls.filter((line) => line.includes("compression-level")), []);
    });
  }

  test("a clip thumbnail does not pack the frame that it throws away", () => {
    const frames = generate("eyes", "1").calls.filter((line) => line.startsWith("ffmpeg "));
    assert.equal(frames.length, 1);
    assert.match(frames[0], /-frames:v 1 .*\/first\.ppm$/);
  });
});

describe("a custom layout", () => {
  write(at("text.conf"), "title = Desk $HOST\ntitle_y = 20\ntitle_size = 30\ntitle_color = #12ab9f\nsubtitle = Hi $USER\nsubtitle_y = 12.5\nsubtitle_size = 5\nentry_y = 70\nentry_width = 301\n");

  test("is read once for its thumbnail, not once for each key", () => {
    const { textTools } = runCounted("generate.sh", [at("counted-staging"), at("text.conf"), "custom:text"]);
    assert.deepEqual(textTools, ["awk", "awk", "awk", "awk", "awk", "cut"]);
  });

  test("is read once for its lock design, not once for each key", () => {
    const { textTools } = runCounted("genlock.sh", ["save", "text"], fs.readFileSync(at("text.conf")));
    assert.deepEqual(textTools, ["sed", "sed"]);
    const qml = fs.readFileSync(at("home/.config/omarchy/lock-designs/text.qml"), "utf8");
    assert.match(qml, /text: "Desk desk"\n\s+color: "#12ab9f"/);
    assert.match(qml, /text: "Hi sam"/);
    assert.match(qml, /lock\.height \* 20 \/ 100/);
    assert.match(qml, /lock\.height \* 70 \/ 100/);
  });

  test("puts its texts and its entry at the scaled sizes and places", () => {
    const compose = generate("custom", "1", [at("text.conf"), "custom:text"]).calls.at(-1);
    assert.match(compose, /-pointsize 18 -fill #12ab9f -gravity north -annotate \+0\+72 Desk desk/);
    assert.match(compose, /-pointsize 7 -fill #\w{6} -gravity north -annotate \+0\+47 Hi sam/);
    assert.match(compose, /-resize 150x \) -gravity north -geometry \+0\+271 /);
  });
});
