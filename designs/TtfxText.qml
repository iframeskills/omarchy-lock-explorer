import QtQuick
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import "Ttfx.js" as Ttfx

// Plays a ttfx effect (Omarchy's terminal text effects, /usr/bin/ttfx) on a
// block of text. ttfx paces the animation itself and streams ANSI frames on
// stdout; every frame starts with a cursor-up, which is where one ends and the
// next begins. Only the newest frame is parsed and painted, once per rendered
// frame, so a slow machine skips frames instead of falling behind.
//
// Nothing here touches authentication. If ttfx is missing or fails, the text
// is shown plain in the theme color.
Item {
  id: fx

  property string text: ""
  property string effect: "decrypt"
  // Options after the effect name, per effect: { burn: ["--burn-colors", ...] }.
  // An entry can also be a named variant of an effect,
  // { blip: { effect: "vhstape", args: [...] } }, played with play("blip").
  // Effects not listed get the theme preset from Ttfx.js.
  property var effectOptions: ({})
  // ttfx frame rate. Effects are a fixed number of frames, so a higher rate
  // plays the same effect faster.
  property int frameRate: 60
  // Paints per second at most. ttfx keeps its own pace, frames in between are
  // skipped, so this trades smoothness for CPU without slowing the effect.
  property int maxPaintRate: 60
  // Canvas in cells. 0 fits the text with `margin` cells around it.
  property int columns: 0
  property int rows: 0
  property int margin: 2
  // Where the text sits in the canvas: c, n, s, e, w, ne, nw, se or sw.
  property string anchorText: "c"

  property int pixelSize: Style.font.body
  property string fontFamily: Style.font.family
  property color textColor: Commons.Color.lock.text
  property color accentColor: Commons.Color.lock.borderActive
  property color mutedColor: Commons.Color.muted
  property color errorColor: Commons.Color.lock.textError
  property color backgroundColor: Commons.Color.background

  // Plays an effect again whenever `text` changes: `replayEffect`, or `effect`
  // when that is empty.
  property bool replayOnTextChange: true
  property string replayEffect: ""
  property bool autoPlay: true
  // Frame rate for the automatic play on load, 0 for `frameRate`.
  property int autoPlayRate: 0
  // Stop ttfx while nothing shows it. Items keep visible: true inside a window
  // that is not mapped, and the lock surface and the explorer preview both
  // keep their design loaded in one, so the window has to be checked too.
  // Nothing to draw for while the display is off, and ttfx is a process and a
  // canvas repaint per frame -- the most expensive thing a design does. The
  // design carries that as DesignBase.animating; this sits some way inside it,
  // so the flag is found by walking up the parents. Reading it here is what
  // binds to it, so the effect stops and starts with the panel.
  readonly property bool designAwake: {
    var p = parent
    while (p) {
      if (p.animating !== undefined) return p.animating === true
      p = p.parent
    }
    return true
  }
  property bool active: designAwake && visible && Window.window !== null && Window.window.visible

  readonly property bool playing: proc.running
  readonly property int textColumns: {
    var w = 0
    var lines = String(text).split("\n")
    for (var i = 0; i < lines.length; i++) w = Math.max(w, lines[i].length)
    return w
  }
  readonly property int textRows: String(text).split("\n").length
  readonly property int canvasColumns: columns > 0 ? columns : textColumns + margin * 2
  readonly property int canvasRows: rows > 0 ? rows : textRows + margin * 2
  readonly property real cellWidth: probe.contentWidth / 10
  readonly property real cellHeight: Math.ceil(probe.contentHeight)

  signal finished()
  // Reduce motion shows a still frame of the design; the moment an effect is
  // done is the frame worth holding, so the design is told (DesignBase).
  onFinished: {
    var p = parent
    while (p) {
      if (typeof p.stillRequested === "function") { p.stillRequested(); return }
      p = p.parent
    }
  }

  implicitWidth: Math.ceil(canvasColumns * cellWidth)
  implicitHeight: canvasRows * cellHeight

  property string queuedEffect: ""
  property int queuedRate: 0
  property bool replayDue: false
  property string runningEffect: ""
  property int runningRate: 0
  property real sincePaint: 1
  property var frameRows: []
  property bool frameStarted: false
  property var latestRows: null
  property bool gotFrame: false
  property var frame: []

  function palette() {
    return { text: textColor, accent: accentColor, muted: mutedColor, error: errorColor, background: backgroundColor }
  }

  // Plays `name`, or `effect` when omitted, at `rate` frames per second or
  // `frameRate`. A running effect is cut short.
  function play(name, rate) {
    if (!active || text.length === 0) return
    replayDue = false
    queuedEffect = name || effect
    queuedRate = rate || 0
    if (proc.running) { proc.running = false; return } // onExited starts the queued one
    start()
  }

  function replay() {
    if (!autoPlay) return
    replayDue = true
    Qt.callLater(playDue)
  }

  function playDue() { if (replayDue) play(effect, autoPlayRate) }

  function stop() {
    queuedEffect = ""
    proc.running = false
  }

  function start() {
    var name = queuedEffect || effect
    var rate = queuedRate || frameRate
    queuedEffect = ""
    queuedRate = 0
    runningEffect = name
    runningRate = rate
    var option = effectOptions ? effectOptions[name] : undefined
    var ttfxEffect = option && option.effect ? option.effect : name
    var extra = option ? (option.effect ? option.args || [] : option) : Ttfx.effectArgs(name, palette())
    frameRows = []
    frameStarted = false
    canvas.lastPaint = null
    proc.command = [
      "sh", "-c", "t=$1; shift; exec ttfx \"$@\" <<__TTFX_TEXT__\n$t\n__TTFX_TEXT__", "ttfx",
      text,
      "--ignore-terminal-dimensions",
      "--canvas-width", String(canvasColumns),
      "--canvas-height", String(canvasRows),
      "--anchor-canvas", "c",
      "--anchor-text", anchorText,
      "--frame-rate", String(rate),
      "--terminal-background-color", Ttfx.hex(backgroundColor),
      ttfxEffect
    ].concat(extra)
    proc.running = true
  }

  // Measures a cell the way the Canvas will draw it. FontMetrics resolves a
  // generic family like "monospace" to a different face and comes out narrow.
  Text {
    id: probe
    visible: false
    text: "MMMMMMMMMM"
    font.family: fx.fontFamily
    font.pixelSize: fx.pixelSize
  }

  Process {
    id: proc
    stdout: SplitParser {
      splitMarker: "\n"
      onRead: function(data) { fx.feed(data) }
    }
    onExited: function(exitCode) {
      if (fx.frameStarted && fx.frameRows.length > 0) fx.latestRows = fx.frameRows
      fx.frameRows = []
      fx.frameStarted = false
      // Starting again from inside this handler is ignored, so wait a turn.
      if (fx.queuedEffect.length > 0 && fx.active) { Qt.callLater(fx.start); return }
      if (exitCode !== 0 && !fx.gotFrame) console.warn("TtfxText: ttfx exited with " + exitCode)
      fx.finished()
    }
  }

  function feed(line) {
    var re = /\x1b\[\d+A/
    for (;;) {
      var m = re.exec(line)
      if (!m) break
      if (frameStarted) {
        frameRows.push(line.substring(0, m.index))
        latestRows = frameRows
      }
      frameRows = []
      frameStarted = true
      line = line.substring(m.index + m[0].length)
    }
    if (frameStarted) frameRows.push(line)
  }

  FrameAnimation {
    running: fx.latestRows !== null
    onTriggered: {
      fx.sincePaint += frameTime
      if (fx.sincePaint < 1 / Math.max(1, fx.maxPaintRate) - 0.004) return
      fx.sincePaint = 0
      var rows = fx.latestRows
      fx.latestRows = null
      if (!rows) return
      fx.frame = rows
      fx.gotFrame = true
      canvas.requestPaint()
    }
  }

  // Before the first frame arrives the plain text would flash up and vanish
  // again, so it only shows once ttfx has had its chance.
  readonly property bool showPlain: !gotFrame && !proc.running && queuedEffect.length === 0
  onShowPlainChanged: canvas.repaintAll()

  Canvas {
    id: canvas
    anchors.centerIn: parent
    width: Math.ceil(fx.canvasColumns * fx.cellWidth)
    height: fx.canvasRows * fx.cellHeight
    // Painted on its own thread, so a busy effect does not hold up the
    // field and the rest of the lock screen.
    renderStrategy: Canvas.Threaded
    onWidthChanged: repaintAll()
    onHeightChanged: repaintAll()
    onAvailableChanged: repaintAll()

    property var lastPaint: null
    property var inkCache: ({})

    function repaintAll() {
      lastPaint = null
      requestPaint()
    }

    function inkOf(text) {
      var ink = inkCache[text]
      if (ink !== undefined) return ink
      fineInkMetrics.text = text
      var fine = fineInkMetrics.tightBoundingRect, scale = fineInkMetrics.finerBy
      ink = { left: (fine.x - 1) / scale, top: (fine.y - 1) / scale, right: (fine.x + fine.width + 1) / scale, bottom: (fine.y + fine.height + 1) / scale }
      if (text.length > 1) {
        inkMetrics.text = text
        var tight = inkMetrics.tightBoundingRect
        ink.left = Math.min(ink.left, tight.x - 1)
        ink.right = Math.max(ink.right, tight.x + tight.width + 1)
      }
      inkCache[text] = ink
      return ink
    }

    function paintedPieces(layout) {
      if (!fx.gotFrame) {
        var plain = fx.showPlain ? Ttfx.plainFrame(fx.text, fx.canvasColumns, fx.canvasRows, fx.textColor) : []
        return plain.map(function(runs, r) { return Ttfx.rowPieces(runs, r, layout, inkOf) })
      }
      var before = lastPaint
      return fx.frame.map(function(row, r) {
        if (before && before.frame[r] === row) return before.pieces[r]
        return Ttfx.rowPieces(Ttfx.parseRow(row), r, layout, inkOf, before ? before.pieces[r] : null)
      })
    }

    onPaint: {
      var ctx = getContext("2d")
      var layout = {
        cellWidth: fx.cellWidth, cellHeight: fx.cellHeight, columns: fx.canvasColumns, rows: fx.canvasRows,
        baseline: fx.cellHeight / 2 + lineMetrics.baselineBelowMiddle,
        pixelRatio: Window.window && Window.window.devicePixelRatio || 1,
        textColor: String(fx.textColor), font: fx.pixelSize + "px \"" + fx.fontFamily + "\""
      }
      var key = JSON.stringify(layout)
      if (lastPaint && lastPaint.key !== key) lastPaint = null
      if (!lastPaint) inkCache = {}
      var pieces = paintedPieces(layout)
      var changes = lastPaint ? Ttfx.changedCells(lastPaint.pieces, pieces, layout) : null
      lastPaint = { key: key, frame: fx.gotFrame ? fx.frame : [], pieces: pieces }
      if (changes && changes.areas.length === 0) return

      ctx.save()
      if (changes) {
        ctx.beginPath()
        for (var k = 0; k < changes.areas.length; k++) {
          var area = changes.areas[k]
          ctx.rect(area.x, area.y, area.width, area.height)
        }
        ctx.clip()
      }
      ctx.clearRect(0, 0, width + 1, height + 1)
      ctx.font = layout.font
      ctx.textBaseline = "alphabetic"
      for (var r = 0; r < pieces.length; r++) {
        for (var i = 0; i < pieces[r].length; i++) {
          var piece = pieces[r][i]
          if (changes && !Ttfx.touches(changes, piece, layout)) continue
          ctx.fillStyle = piece.color
          if (!piece.block) {
            ctx.fillText(piece.text, piece.x, piece.y)
            continue
          }
          if (piece.alpha !== 1) ctx.globalAlpha = piece.alpha
          ctx.fillRect(piece.x, piece.y, piece.width, piece.height)
          if (piece.alpha !== 1) ctx.globalAlpha = 1
        }
      }
      ctx.restore()
    }
  }

  FontMetrics {
    id: lineMetrics
    font: probe.font
    readonly property int wholeAscent: Math.round(ascent)
    readonly property int baselineBelowMiddle: wholeAscent - (wholeAscent >> 1) - Math.round(descent)
  }

  TextMetrics { id: inkMetrics; font: probe.font }

  TextMetrics {
    id: fineInkMetrics
    readonly property int finerBy: 16
    font.family: fx.fontFamily
    font.pixelSize: fx.pixelSize * finerBy
  }

  onTextChanged: if (replayOnTextChange && (gotFrame || proc.running)) play(replayEffect)
  // The first play usually starts before the design has its size, so a canvas
  // that changes under a running effect starts that effect over at the new size.
  onCanvasColumnsChanged: Qt.callLater(restartForSize)
  onCanvasRowsChanged: Qt.callLater(restartForSize)
  function restartForSize() {
    if (proc.running && queuedEffect.length === 0) play(runningEffect, runningRate)
  }
  onActiveChanged: {
    if (!active) stop()
    else replay()
  }
  Component.onCompleted: replay()
}
