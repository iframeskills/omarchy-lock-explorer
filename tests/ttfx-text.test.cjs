const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { quickshellSkip, runProbe, themedCommons } = require("./quickshell-probe.cjs");

const esc = "\x1b";
const reset = `${esc}[0m`;
const rgb = (r, g, b) => `${esc}[38;2;${r};${g};${b}m`;
const columns = 30;
const rows = 12;
const changesPerFrame = 6;

const ttfx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../designs/Ttfx.js"), "utf8").replace(".pragma library", ""), ttfx);
const runsOf = (row) => JSON.parse(JSON.stringify(ttfx.parseRow(row)));

function seeded(seed) {
  let state = seed;
  return (limit) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * limit);
  };
}

function animation(frames) {
  const random = seeded(7);
  const glyphs = [..."ｱｲｳｶｷ#Wjg_│─┼漢█▀▄▌▐░▒▓ "];
  const cell = () => ({ glyph: glyphs[random(glyphs.length)], color: rgb(40 * random(6), 40 * random(6), 200) });
  const grid = Array.from({ length: rows }, () => Array.from({ length: columns }, cell));
  const text = () => grid.map((row) => row.map(({ glyph, color }) => (glyph === " " ? " " : `${color}${glyph}${reset}`)).join(""));
  const out = [text()];
  while (out.length < frames) {
    for (let k = 0; k < changesPerFrame; k++) {
      const row = grid[random(rows)];
      const at = random(columns);
      row[at] = k % 3 === 0 ? { ...row[at], color: cell().color } : cell();
    }
    out.push(text());
  }
  return out;
}

const onOneThread = ["designs/TtfxText.qml", "renderStrategy: Canvas.Threaded", "renderStrategy: Canvas.Immediate"];
const counted = [
  onOneThread,
  ["designs/TtfxText.qml", "  id: fx\n", "  id: fx\n  property int drawn: 0\n"],
  ["designs/TtfxText.qml", "ctx.fillStyle = piece.color", "ctx.fillStyle = piece.color; fx.drawn++"],
];

const pictureProbe = `import QtQuick
import Quickshell
import "designs"
Item {
  id: top
  property var frames: ${JSON.stringify(animation(13))}
  property var same: []
  property var drawn: []
  property var whole: []
  property string picture
  property var canvas
  property int step: 0
  FloatingWindow {
    visible: true
    implicitWidth: 400
    implicitHeight: 350
    TtfxText { id: fx; active: false; text: "x"; columns: ${columns}; rows: ${rows}; pixelSize: 15; fontFamily: "monospace" }
  }
  Component.onCompleted: {
    for (var i = 0; i < fx.children.length; i++) if (fx.children[i].repaintAll) canvas = fx.children[i]
    fx.gotFrame = true
    fx.frame = frames.shift()
    canvas.painted.connect(function() { after.restart() })
    canvas.repaintAll()
  }
  Timer {
    id: after
    interval: 1
    onTriggered: {
      var phase = top.step++ % 2
      if (phase === 0) {
        if (top.picture.length > 0) {
          top.whole.push(fx.drawn)
          top.same.push(top.canvas.toDataURL() === top.picture)
        }
        fx.drawn = 0
        if (top.frames.length === 0) {
          console.warn("RESULT " + JSON.stringify({ same: top.same, drawn: top.drawn, whole: top.whole }))
          return
        }
        fx.frame = top.frames.shift()
        top.canvas.requestPaint()
      } else {
        top.drawn.push(fx.drawn)
        top.picture = top.canvas.toDataURL()
        fx.drawn = 0
        top.canvas.repaintAll()
      }
    }
  }
}
`;

const playProbe = `import QtQuick
import Quickshell
import "designs"
Item {
  id: top
  property var seen: []
  property int ends: 0
  function row(at) { return fx.frame[at] === undefined ? null : String(fx.frame[at]) }
  function report() { seen.push({ gotFrame: fx.gotFrame, plain: fx.showPlain, first: row(0), second: row(1) }) }
  FloatingWindow {
    visible: true
    implicitWidth: 400
    implicitHeight: 300
    TtfxText {
      id: fx
      text: "one\\ntwo"
      onFinished: { top.ends++; settle.restart() }
    }
  }
  Timer {
    id: settle
    interval: 60
    onTriggered: {
      top.report()
      if (top.ends === 1) fx.text = "three\\nfour"
      else console.warn("RESULT " + JSON.stringify({ seen: top.seen }))
    }
  }
}
`;

const fakeTtfx = `#!/bin/sh
read -r first
read -r second
printf 'start\\nstart\\033[2Aold %s\\nold\\033[2Anew %s\\nnew %s' "$first" "$first" "$second"
`;

test("a row keeps its colors, columns and runs", () => {
  const red = rgb(255, 0, 0);
  assert.deepEqual(runsOf(`${red}a${reset}${red}b${reset} ${red}c${reset}`), [
    { col: 0, text: "ab", color: "#ff0000" },
    { col: 3, text: "c", color: "#ff0000" },
  ]);
  assert.deepEqual(runsOf(`${red}a${esc}[1mb${esc}[39mc${reset}d`), [
    { col: 0, text: "ab", color: "#ff0000" },
    { col: 2, text: "cd", color: null },
  ]);
  assert.deepEqual(runsOf(`${esc}8${esc}7  ${esc}[48;2;1;2;3m${esc}[38;5;9mx${reset}\r`), [{ col: 2, text: "x", color: null }]);
  assert.deepEqual(runsOf(`${red}a ${reset}${red}b${reset}`), [
    { col: 0, text: "a", color: "#ff0000" },
    { col: 2, text: "b", color: "#ff0000" },
  ]);
  assert.deepEqual(runsOf("__proto__"), [{ col: 0, text: "__proto__", color: null }]);
});

test("a cell that a frame repeats is decoded once", () => {
  const decode = ttfx.sgr;
  let decoded = 0;
  ttfx.sgr = (...args) => {
    decoded++;
    return decode(...args);
  };
  const cells = [1, 2, 3].map((blue) => `${rgb(7, 8, blue)}ｱ${reset}`);
  for (let row = 0; row < 50; row++) ttfx.parseRow(cells.join("").repeat(30));
  ttfx.sgr = decode;
  assert.equal(decoded, 3);
});

describe("the ttfx text", { concurrency: true, skip: quickshellSkip }, () => {
  for (const [scale, baseline] of [[1, 0.067], [1.25, 0.0896], [1.5, 0.0808]]) {
    test(`a frame paints only what changed and gives the same picture as a full paint at scale ${scale}`, async () => {
      const { same, drawn, whole } = await runProbe(pictureProbe, counted, { commons: themedCommons, scale });
      assert.equal(same.length, 12);
      assert.deepEqual(same.filter((equal) => !equal), []);
      const sum = (list) => list.reduce((total, count) => total + count, 0);
      const share = sum(drawn) / sum(whole);
      assert.ok(share > 0 && share <= baseline * 1.05, `a frame paints ${share.toFixed(4)} of the pieces, the limit is ${(baseline * 1.05).toFixed(4)}`);
    });
  }

  test("the last frame stays when ttfx ends, and a new text plays again", async () => {
    const { seen } = await runProbe(playProbe, [], { commons: themedCommons, tools: { ttfx: fakeTtfx } });
    assert.deepEqual(seen, [
      { gotFrame: true, plain: false, first: "new one", second: "new two" },
      { gotFrame: true, plain: false, first: "new three", second: "new four" },
    ]);
  });

  test("the plain text shows when ttfx fails", async () => {
    const failing = playProbe.replace("if (top.ends === 1) fx.text", "if (top.ends === 0) fx.text");
    const { seen } = await runProbe(failing, [], { commons: themedCommons, tools: { ttfx: "#!/bin/sh\nexit 1\n" } });
    assert.deepEqual(seen, [{ gotFrame: false, plain: true, first: null, second: null }]);
  });
});
