.pragma library

// Helpers for TtfxText.qml: effect presets in the theme's colors, the ANSI
// frame parser, and a block font for clocks that ttfx can animate cell by cell.

// Effects that finish on their own in a few seconds on a clock-sized text.
// matrix never ends and swarm/rings/fireworks run 20-40 s, so they are left out.
var QUICK = ["expand", "highlight", "middleout", "slide", "slice", "wipe", "rain", "pour", "scattered", "randomsequence", "sweep", "smoke"]
var SHOWY = ["beams", "burn", "crumble", "unstable", "laseretch", "synthgrid", "decrypt", "bouncyballs", "spray", "print", "errorcorrect", "bubbles"]

function hex(c) { return String(c).replace("#", "").slice(-6) }

// Theme-colored options per effect. `p` carries text, accent, muted, error and
// background colors. Anything not listed gets only the final gradient.
function effectArgs(effect, p) {
  var text = hex(p.text), accent = hex(p.accent), muted = hex(p.muted), error = hex(p.error)
  var final = ["--final-gradient-stops", accent, text, "--final-gradient-direction", "vertical"]
  switch (effect) {
  case "decrypt":
    return ["--typing-speed", "8", "--ciphertext-colors", muted, accent, text].concat(final)
  case "beams":
    return ["--beam-gradient-stops", text, accent].concat(final)
  case "burn":
    return ["--starting-color", muted, "--burn-colors", text, accent, error, muted].concat(final)
  case "synthgrid":
    return ["--grid-gradient-stops", muted, accent, "--text-gradient-stops", accent, text]
  case "unstable":
    return ["--unstable-color", error].concat(final)
  case "errorcorrect":
    return ["--error-color", error, "--correct-color", accent].concat(final)
  case "laseretch":
    return ["--laser-gradient-stops", text, accent, "--spark-gradient-stops", text, accent, "--cool-gradient-stops", accent, muted].concat(final)
  case "middleout":
  case "pour":
    return ["--starting-color", muted].concat(final)
  case "smoke":
    return ["--starting-color", muted, "--smoke-gradient-stops", muted, accent].concat(final)
  case "rain":
    return ["--rain-colors", muted, accent, text].concat(final)
  case "bouncyballs":
    return ["--ball-colors", accent, text, muted].concat(final)
  case "bubbles":
    return ["--bubble-colors", accent, text, muted, "--pop-color", text, "--no-rainbow"].concat(final)
  case "highlight":
    return ["--highlight-width", "6"].concat(final)
  default:
    return final
  }
}

// ESC[<params>m -> the foreground it leaves set. ttfx only emits 24-bit
// foregrounds and resets, so 256-color and background codes are skipped.
function sgr(params, current) {
  var parts = params.split(";")
  var color = current
  for (var i = 0; i < parts.length; i++) {
    var n = parts[i] === "" ? 0 : parseInt(parts[i], 10)
    if (n === 0 || n === 39) {
      color = null
    } else if ((n === 38 || n === 48) && parts[i + 1] === "2") {
      if (n === 38) color = "#" + [parts[i + 2], parts[i + 3], parts[i + 4]].map(function(v) {
        var h = Math.max(0, Math.min(255, parseInt(v, 10) || 0)).toString(16)
        return h.length < 2 ? "0" + h : h
      }).join("")
      i += 4
    } else if ((n === 38 || n === 48) && parts[i + 1] === "5") {
      i += 2
    }
  }
  return color
}

function parseChunk(chunk) {
  var runs = [], color = null, col = 0, run = null
  var i = 0, n = chunk.length
  while (i < n) {
    var code = chunk.charCodeAt(i)
    if (code === 27) {
      if (chunk.charCodeAt(i + 1) === 91) {
        var j = i + 2
        // Parameter bytes run until the final byte, 0x40-0x7e.
        while (j < n) {
          var cj = chunk.charCodeAt(j)
          if (cj >= 64 && cj <= 126) break
          j++
        }
        if (chunk.charCodeAt(j) === 109) color = sgr(chunk.substring(i + 2, j), color)
        i = j + 1
      } else {
        i += 2
      }
      continue
    }
    i++
    if (code === 13) continue
    if (code === 32) { run = null; col++; continue }
    if (run === null || run.color !== color) {
      run = { col: col, text: "", color: color }
      runs.push(run)
    }
    run.text += chunk.charAt(i - 1)
    col++
  }
  return { runs: runs, columns: col, open: run !== null }
}

var RESET = "\x1b[0m"
var chunkCache = Object.create(null)
var chunkCacheSize = 0

function chunkCached(chunk) {
  var hit = chunkCache[chunk]
  if (hit !== undefined) return hit
  if (chunkCacheSize > 8192) { chunkCache = Object.create(null); chunkCacheSize = 0 }
  hit = parseChunk(chunk)
  chunkCache[chunk] = hit
  chunkCacheSize++
  return hit
}

// One output row -> runs of { col, text, color }. A run is cut at every space
// and color change, since nothing is drawn for a space.
function parseRow(row) {
  var runs = [], col = 0, last = null
  var chunks = row.split(RESET)
  for (var k = 0; k < chunks.length; k++) {
    if (chunks[k].length === 0) continue
    var chunk = chunkCached(chunks[k])
    for (var i = 0; i < chunk.runs.length; i++) {
      var run = chunk.runs[i]
      if (last !== null && i === 0 && run.col === 0 && run.color === last.color) {
        last.text += run.text
        continue
      }
      last = { col: col + run.col, text: run.text, color: run.color }
      runs.push(last)
    }
    if (chunk.columns > 0 && !chunk.open) last = null
    col += chunk.columns
  }
  return runs
}

// Block elements are drawn as rectangles so neighbouring cells meet without
// the hairline seams a font leaves. [x, y, w, h, alpha] in cell fractions.
var BLOCKS = {
  "█": [0, 0, 1, 1, 1], "▀": [0, 0, 1, 0.5, 1], "▄": [0, 0.5, 1, 0.5, 1],
  "▌": [0, 0, 0.5, 1, 1], "▐": [0.5, 0, 0.5, 1, 1],
  "░": [0, 0, 1, 1, 0.25], "▒": [0, 0, 1, 1, 0.5], "▓": [0, 0, 1, 1, 0.75],
  "▁": [0, 0.875, 1, 0.125, 1], "▂": [0, 0.75, 1, 0.25, 1], "▃": [0, 0.625, 1, 0.375, 1],
  "▅": [0, 0.375, 1, 0.625, 1], "▆": [0, 0.25, 1, 0.75, 1], "▇": [0, 0.125, 1, 0.875, 1],
  "▏": [0, 0, 0.125, 1, 1], "▎": [0, 0, 0.25, 1, 1], "▍": [0, 0, 0.375, 1, 1],
  "▋": [0, 0, 0.625, 1, 1], "▊": [0, 0, 0.75, 1, 1], "▉": [0, 0, 0.875, 1, 1]
}

function rowPieces(runs, row, layout, inkOf, before) {
  var pieces = [], old = before || [], o = 0
  for (var k = 0; k < runs.length; k++) {
    var run = runs[k], t = run.text, i = 0, n = t.length
    var color = run.color || layout.textColor
    while (o < old.length && old[o].col < run.col) o++
    if (o < old.length && old[o].col === run.col && old[o].text === t && old[o].color === color) {
      pieces.push(old[o++])
      continue
    }
    while (i < n) {
      var b = BLOCKS[t.charAt(i)]
      var j = i + 1
      if (!b) while (j < n && !BLOCKS[t.charAt(j)]) j++
      // Only whole-width blocks of the same kind merge sideways.
      else if (b[0] === 0 && b[2] === 1) while (j < n && t.charAt(j) === t.charAt(i)) j++
      var col = run.col + i
      var text = i === 0 && j === n ? t : t.substring(i, j)
      while (o < old.length && old[o].col < col) o++
      var same = o < old.length && old[o].col === col && old[o].color === color && old[o].text === text
      pieces.push(same ? old[o] : b ? blockPiece(b, text, color, col, row, layout) : textPiece(text, color, col, row, layout, inkOf(text)))
      i = j
    }
  }
  return pieces
}

function textPiece(text, color, col, row, layout, ink) {
  var x = col * layout.cellWidth
  var baseline = row * layout.cellHeight + layout.baseline
  return growToMonitorPixels({ block: false, col: col, text: text, color: color, x: x, y: baseline,
    left: x + ink.left, top: baseline + ink.top, right: x + ink.right, bottom: baseline + ink.bottom }, layout.pixelRatio)
}

// Rectangles are snapped to whole pixels and grown to the next one, so cells
// overlap instead of leaving a seam.
function blockPiece(b, text, color, col, row, layout) {
  var cw = layout.cellWidth, ch = layout.cellHeight, x = col * cw, y = row * ch
  var x0 = Math.floor(x + b[0] * cw), y0 = Math.floor(y + b[1] * ch)
  var x1 = b[0] === 0 && b[2] === 1 ? Math.ceil((col + text.length) * cw) : Math.ceil(x + (b[0] + b[2]) * cw)
  var y1 = Math.ceil(y + (b[1] + b[3]) * ch)
  return growToMonitorPixels({ block: true, col: col, text: text, color: color, x: x0, y: y0, width: x1 - x0, height: y1 - y0, alpha: b[4],
    left: x0, top: y0, right: x1, bottom: y1 }, layout.pixelRatio)
}

function growToMonitorPixels(piece, ratio) {
  piece.left = Math.floor(piece.left * ratio) / ratio
  piece.top = Math.floor(piece.top * ratio) / ratio
  piece.right = Math.ceil(piece.right * ratio) / ratio
  piece.bottom = Math.ceil(piece.bottom * ratio) / ratio
  return piece
}

function cellSpan(box, layout) {
  return {
    firstColumn: Math.max(0, Math.floor(box.left / layout.cellWidth)),
    lastColumn: Math.min(layout.columns, Math.ceil(box.right / layout.cellWidth)) - 1,
    firstRow: Math.max(0, Math.floor(box.top / layout.cellHeight)),
    lastRow: Math.min(layout.rows, Math.ceil(box.bottom / layout.cellHeight)) - 1
  }
}

function changedCells(before, after, layout) {
  var changed = [], total = 0
  for (var r = 0; r < Math.max(before.length, after.length); r++) {
    var a = before[r] || [], b = after[r] || [], i = 0, j = 0
    total += b.length
    if (a === b) continue
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; continue }
      if (j >= b.length || (i < a.length && a[i].col <= b[j].col)) changed.push(a[i++])
      else changed.push(b[j++])
    }
  }
  if (changed.length * 2 > total) return null
  var columns = layout.columns, cells = new Uint8Array(layout.rows * columns)
  for (var k = 0; k < changed.length; k++) {
    var span = cellSpan(changed[k], layout)
    for (var row = span.firstRow; row <= span.lastRow; row++)
      for (var col = span.firstColumn; col <= span.lastColumn; col++) cells[row * columns + col] = 1
  }
  return { cells: cells, areas: changed.length > 0 ? disjointAreas(cells, layout) : [] }
}

function disjointAreas(cells, layout) {
  var areas = [], ratio = layout.pixelRatio, columns = layout.columns
  function pastTheEdge(at) { return Math.ceil(at) + 1 }
  function monitorPixel(at) { return Math.round(at * ratio) / ratio }
  for (var row = 0; row < layout.rows; row++) {
    for (var col = 0; col < columns; col++) {
      if (!cells[row * columns + col]) continue
      var first = col
      while (col < columns && cells[row * columns + col]) col++
      var left = monitorPixel(first * layout.cellWidth), top = monitorPixel(row * layout.cellHeight)
      var right = col === columns ? pastTheEdge(col * layout.cellWidth) : monitorPixel(col * layout.cellWidth)
      var bottom = row === layout.rows - 1 ? pastTheEdge((row + 1) * layout.cellHeight) : monitorPixel((row + 1) * layout.cellHeight)
      areas.push({ x: left, y: top, width: right - left, height: bottom - top })
    }
  }
  return areas
}

function touches(changes, piece, layout) {
  var span = cellSpan(piece, layout)
  for (var row = span.firstRow; row <= span.lastRow; row++)
    for (var col = span.firstColumn; col <= span.lastColumn; col++)
      if (changes.cells[row * layout.columns + col]) return true
  return false
}

// Plain text as parsed rows, centered on the canvas like ttfx would, for when
// ttfx is not there to animate it.
function plainFrame(text, columns, rows, color) {
  var lines = String(text).split("\n")
  var width = 0
  for (var i = 0; i < lines.length; i++) width = Math.max(width, lines[i].length)
  var left = Math.max(0, Math.floor((columns - width) / 2))
  var top = Math.max(0, Math.floor((rows - lines.length) / 2))
  var frame = []
  for (var r = 0; r < top; r++) frame.push([])
  for (var k = 0; k < lines.length; k++) {
    frame.push(parseRow(lines[k]).map(function(run) {
      return { col: run.col + left, text: run.text, color: String(color) }
    }))
  }
  return frame
}

// What a custom input shows instead of the typed text: checking, the failure,
// the security key's status, or `idle` when there is nothing to report.
function inputStatus(lock, idle) {
  if (!lock) return idle
  if (lock.authenticatingPassword) return "Checking…"
  if (lock.errorState) return lock.failureMessage
  if (lock.fido2Active) return lock.fido2Status.length > 0 ? lock.fido2Status : "Waiting for your key…"
  return idle
}

// The typed password as a custom input shows it: dots, or the text itself
// while the eye toggle is on, capped at `max` characters from the end.
function masked(lock, dot, max) {
  if (!lock) return ""
  var t = lock.passwordVisible && !lock.fido2Active ? lock.passwordText : dot.repeat(lock.passwordText.length)
  return t.length > max ? "…" + t.slice(t.length - max + 1) : t
}

// The square Omarchy logo from /usr/share/omarchy/icon.txt, for when neither
// the branding copy nor that file can be read.
var ICON = [
  "██████████████████████████████████████████████████████",
  "██████████████████████████████████████████████████████",
  "████                     ████                     ████",
  "████                     ████                     ████",
  "████    █████████████████████         ████████    ████",
  "████    █████████████████████         ████████    ████",
  "████    ████                              ████    ████",
  "████    ████                              ████    ████",
  "████    ████                              ████    ████",
  "████    ████                              ████    ████",
  "████    ████                              ████    ████",
  "████    ████                              ████    ████",
  "████████████                              ████    ████",
  "████████████                              ████    ████",
  "████    ████                              ████    ████",
  "████    ████                              ████    ████",
  "████    ████                              ████    ████",
  "████    ████                              ████    ████",
  "████    ████                              ████    ████",
  "████    ████                              ████    ████",
  "████    ██████████████████████████████████████    ████",
  "████    ██████████████████████████████████████    ████",
  "████                     ████                     ████",
  "████                     ████                     ████",
  "█████████████████████████████     ████████████████████",
  "█████████████████████████████     ████████████████████"
].join("\n")

// 3x5 digits, each lit pixel two cells wide so they come out square-ish.
var GLYPHS = {
  "0": ["###", "# #", "# #", "# #", "###"],
  "1": [" # ", "## ", " # ", " # ", "###"],
  "2": ["###", "  #", "###", "#  ", "###"],
  "3": ["###", "  #", "###", "  #", "###"],
  "4": ["# #", "# #", "###", "  #", "  #"],
  "5": ["###", "#  ", "###", "  #", "###"],
  "6": ["###", "#  ", "###", "# #", "###"],
  "7": ["###", "  #", "  #", "  #", "  #"],
  "8": ["###", "# #", "###", "# #", "###"],
  "9": ["###", "# #", "###", "  #", "###"],
  ":": [" ", "#", " ", "#", " "]
}

function blockText(text) {
  var chars = String(text).split("").filter(function(c) { return GLYPHS[c] !== undefined })
  var rows = ["", "", "", "", ""]
  for (var k = 0; k < chars.length; k++) {
    var g = GLYPHS[chars[k]]
    for (var r = 0; r < 5; r++) {
      if (k > 0) rows[r] += "  "
      rows[r] += g[r].replace(/#/g, "██").replace(/ /g, "  ")
    }
  }
  return rows.join("\n")
}
