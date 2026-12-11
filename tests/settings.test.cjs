const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { describe, test } = require("node:test");
const { desktopCommands, offscreenService, quickshellSkip, runProbe, standInSessionLock, themedCommons } = require("./quickshell-probe.cjs");

const tapLimitMs = 100;
const maxRounds = 6;
const pluginId = "io.github.sirjul1337.lock-explorer";
const shellFile = ".config/omarchy/shell.json";
const copyFile = ".config/omarchy/lock-explorer.json";
const themeFile = ".local/state/omarchy/current/theme.name";
const otherPlugin = { id: "other.plugin", keep: [1, 2] };
const shellJson = (...entries) => JSON.stringify({ version: 1, plugins: [otherPlugin, ...entries] });

const settings = [
  { key: "design", set: 's.setDesign("editorial")', read: "s.designId", value: "editorial", reset: 's.setDesign("card")', initial: "card", keeps: true, refused: ['s.setDesign("no-such-design")'] },
  { key: "clock12", set: "s.setTwelveHour(true)", read: "s.twelveHour", value: true, reset: "s.setTwelveHour(false)", initial: false },
  { key: "favorites", set: 's.toggleFavorite("rain")', read: "s.favorites", value: ["rain"], reset: 's.toggleFavorite("rain")', initial: [], refused: ['s.toggleFavorite("no-such-design")'] },
  { key: "hideCapsBadge", set: 's.setFieldItem("caps", false)', read: "!s.showCapsBadge", value: true, reset: 's.setFieldItem("caps", true)', initial: false, refused: ['s.setFieldItem("password", false)'] },
  { key: "language", set: 's.setLanguage("de")', read: "s.languageSetting", value: "de", reset: 's.setLanguage("auto")', initial: "auto", refused: ['s.setLanguage("klingon")'] },
  { key: "reduceMotion", set: 's.setReduceMotion("battery")', read: "s.reduceMotion", value: "battery", reset: 's.setReduceMotion("off")', initial: "off", refused: ['s.setReduceMotion("sometimes")'] },
  { key: "uiScale", set: 's.setUiScale("125%")', read: "s.uiScale", value: 1.25, reset: "s.setUiScale(1)", initial: 1, refused: ["s.setUiScale(3)"] },
  { key: "wallpaperBlur", set: 's.setWallpaperBlur("heavy")', read: "s.wallpaperBlur", value: "heavy", reset: 's.setWallpaperBlur("design")', initial: "design", refused: ['s.setWallpaperBlur("fog")'] },
  { key: "wallpaperDim", set: 's.setWallpaperDim("darker")', read: "s.wallpaperDim", value: "darker", reset: 's.setWallpaperDim("design")', initial: "design", refused: ['s.setWallpaperDim("black")'] },
  { key: "mediaControls", set: 's.setMediaControls("on")', read: "s.mediaControls", value: true, reset: 's.setMediaControls("off")', initial: false, refused: ['s.setMediaControls("maybe")'] },
  { key: "ownerMessage", set: 's.setOwnerMessage("  call \\n 555  ")', read: "s.ownerMessage", value: "call 555", reset: 's.setOwnerMessage("")', initial: "", refused: ['s.setOwnerMessage("x".repeat(121))'] },
  { key: "rotateDesigns", set: 's.setRotateDesigns("day")', read: "s.rotateDesigns", value: "day", reset: 's.setRotateDesigns("off")', initial: "off", refused: ['s.setRotateDesigns("hour")'] },
  { key: "inputMonitor", set: 's.setInputMonitor("DP-1")', read: "s.inputMonitor", value: "DP-1", reset: 's.setInputMonitor("all")', initial: "all" },
  { key: "unlock", set: 's.setUnlockAnimation("zoom")', read: "s.unlockAnimation", value: "zoom", reset: 's.setUnlockAnimation("none")', initial: "none", refused: ['s.setUnlockAnimation("spin")'] },
  { key: "unlockMs", set: "s.setUnlockDuration(900)", read: "s.unlockDuration", value: 900, reset: "s.setUnlockDuration(400)", initial: 400, refused: ["s.setUnlockDuration(2001)", 's.setUnlockDuration("")'] },
  { key: "blankMs", set: "s.setBlankDelay(60000)", read: "s.blankDelay", value: 60000, reset: "s.setBlankDelay(5000)", initial: 5000, refused: ["s.setBlankDelay(10)"] },
  { key: "keepDisplayOn", set: "s.setKeepDisplayOn(true)", read: "s.keepDisplayOn", value: true, reset: "s.setKeepDisplayOn(false)", initial: false },
  { key: "wakeGraceMs", set: "s.setWakeGrace(0)", read: "s.wakeInputGrace", value: 0, reset: "s.setWakeGrace(1000)", initial: 1000, refused: ["s.setWakeGrace(-1)"] },
  { key: "faceStart", set: 's.setFaceStart("always")', read: "s.faceStart", value: "always", reset: 's.setFaceStart("wake")', initial: "wake", refused: ['s.setFaceStart("never")'] },
  { key: "powerActions", set: "s.setPowerActions(true)", read: "s.powerActions", value: true, reset: "s.setPowerActions(false)", initial: false, refused: ['s.setPowerActions("")'] },
  { key: "lockOnKeyRemoval", set: "s.setLockOnKeyRemoval(true)", read: "s.lockOnKeyRemoval", value: true, reset: "s.setLockOnKeyRemoval(false)", initial: false, refused: ['s.setLockOnKeyRemoval("maybe")'] },
  { key: "wakeOnKeyInsert", set: "s.setWakeOnKeyInsert(true)", read: "s.wakeOnKeyInsert", value: true, reset: "s.setWakeOnKeyInsert(false)", initial: false },
  { key: "fido2Off", set: "s.setFido2Enabled(false)", read: "!s.fido2Enabled", value: true, reset: "s.setFido2Enabled(true)", initial: false },
  { key: "awayReportOff", set: "s.setAwayReport(false)", read: "!s.awayReport", value: true, reset: "s.setAwayReport(true)", initial: false, refused: ['s.setAwayReport("maybe")'] },
  { key: "tourSeen", set: "s.setTourSeen(true)", read: "s.tourSeen", value: true, reset: "s.setTourSeen(false)", initial: false },
  { key: "avatar", set: 's.setAvatar("file:///a%20b.png")', read: "s.avatarPath", value: "/a b.png", reset: "s.resetAvatar()", initial: "" },
  { key: "video", set: 's.setVideo("/v/a.mp4")', read: "s.videoPath", value: "/v/a.mp4", reset: "s.clearVideo()", initial: "" },
  { key: "sting", set: 's.setSting("/v/b.mp4")', read: "s.stingPath", value: "/v/b.mp4", reset: "s.clearSting()", initial: "" },
  { key: "stingVolume", set: "s.setStingVolume(40)", read: "s.stingVolume", value: 40, reset: "s.setStingVolume(0)", initial: 0, refused: ["s.setStingVolume(101)"] },
  { key: "clipSpeed", set: "s.setClipSpeed(1.5)", read: "s.clipSpeed", value: 1.5, reset: "s.setClipSpeed(1)", initial: 1, refused: ["s.setClipSpeed(0)"] },
  { key: "clipWallpaper", set: "s.setClipWallpaper(true)", read: "s.clipWallpaper", value: true, reset: "s.setClipWallpaper(false)", initial: false },
  { key: "boot", set: 's.setBoot("video:My Clip.MP4")', read: "s.bootSetting", value: "video:My Clip.MP4", reset: 's.setBoot("stock")', initial: "stock", refused: ['s.setBoot("video:../x.mp4")', 's.setBoot("classic")'] },
  { key: "bootResync", set: "s.setBootResync(false)", read: "s.bootResync", value: false, reset: "s.setBootResync(true)", initial: true },
  { key: "bootClipSeconds", set: "s.setBootClipSeconds(7)", read: "s.bootClipSeconds", value: 7, reset: "s.setBootClipSeconds(0)", initial: 0 },
  { key: "bootRotation", set: 's.toggleBootRotation("storm")', read: "s.bootRotation", value: ["storm"], reset: 's.toggleBootRotation("storm")', initial: [], refused: ['s.toggleBootRotation("custom:../x")'] },
];

const probe = (steps) => `import QtQuick
import Quickshell
import Quickshell.Io
Item {
  id: top
  readonly property string home: Quickshell.env("HOME")
  property var seen: ({})
  property int writes: 0
  property int copyReads: 0
  property double since: 0
  readonly property var s: service.item
  QtObject {
    id: host
    function copyRead(event) { top.copyReads += 1; top.seen.event = event.indexOf("settings-copy") === 0 ? event : "" }
    function updateEntryInline(id, entry) {
      var config = top.saved()
      var next = { id: id }
      for (var k in entry) if (k !== "id") next[k] = entry[k]
      config.plugins = config.plugins.filter(function(p) { return p.id !== id }).concat([next])
      top.writes += 1
      disk.setText(JSON.stringify(config))
      return true
    }
  }
  FileView { id: disk; path: top.home + "/${shellFile}"; blockLoading: true; blockWrites: true; atomicWrites: true }
  FileView { id: copy; path: top.home + "/${copyFile}"; blockLoading: true; printErrors: false }
  FileView { id: theme; path: top.home + "/${themeFile}"; blockWrites: true; printErrors: false }
  Loader { id: service }
  function saved() { disk.reload(); return JSON.parse(disk.text()) }
  function entry() { return saved().plugins.filter(function(p) { return p.id === "${pluginId}" })[0] || null }
  function copied() { copy.reload(); try { return JSON.parse(copy.text()) } catch (e) { return null } }
  function owned(entry) { var rest = JSON.parse(JSON.stringify(entry)); delete rest.id; delete rest.enabled; return rest }
  function start() { service.setSource("Service.qml", { shell: host }) }
  function restart() { service.source = ""; start() }
  function elapsed(ms) { return function() { if (!since) since = Date.now(); if (Date.now() - since < ms) return false; since = 0; return true } }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b) }
  property var steps: [
    { then: function() { start() } },
${steps}
  ]
  property double stepAt: Date.now()
  Timer {
    interval: 5; repeat: true; running: true
    onTriggered: {
      var step = top.steps[0]
      var stuck = step.ready && !step.ready()
      if (stuck && Date.now() - top.stepAt < 10000) return
      if (stuck) { top.seen.stuck = { left: top.steps.length, entry: entry(), copy: copied() }; top.steps = [] }
      else { top.steps.shift(); step.then(); top.stepAt = Date.now() }
      if (top.steps.length > 0) return
      stop()
      console.warn("RESULT " + JSON.stringify(top.seen))
    }
  }
}
`;

const commons = { ...themedCommons, Util: "pragma Singleton\nimport QtQml\nQtObject { function cloneJson(value) { return JSON.parse(JSON.stringify(value)) } }\n" };
const tools = Object.fromEntries([...desktopCommands, "pkexec"].map((name) => [name, "#!/bin/sh\nexit 1\n"]));
const extras = path.join(__dirname, "..", "extras");
const runSettings = (steps, home, edits = []) => runProbe(probe(steps), [
  ...offscreenService,
  ["ServiceSettingsStore.qml", "    interval: 2000\n", "    interval: 5\n"],
  ["ServiceSettingsStore.qml", "    interval: 3000\n", "    interval: 600000\n"],
  ["ServiceDesignFiles.qml", 'root.pluginDir + "/extras/list-designs.sh"', JSON.stringify(path.join(extras, "list-designs.sh"))],
  ["ServiceSettingsStore.qml", "root.applySettingsCopy(exitCode, String(settingsCopyOut.text || \"\"))", "{ root.applySettingsCopy(exitCode, String(settingsCopyOut.text || \"\")); root.shell.copyRead(root.lastEvent) }"],
  ...edits,
], { commons, tools, files: standInSessionLock, home });

const readAll = `[${settings.map(({ read }) => read).join(", ")}]`;
const runAll = (calls) => `[${calls.map((call) => `function() { return ${call} }`).join(", ")}].map(function(f) { var t = Date.now(); var r = f(); seen.slowest = Math.max(seen.slowest || 0, Date.now() - t); return r })`;
const own = { id: pluginId, enabled: true, openAs: "full", barIconDefaulted: true, futureSetting: { a: 1 } };

describe("the saved settings", { concurrency: true, skip: quickshellSkip }, () => {
  test("every setting lasts over a restart, leaves the rest of the file alone, and goes away when it is put back", async () => {
    const round = () => runSettings(`
    { then: function() { seen.before = ${readAll}; seen.accepted = ${runAll(settings.map(({ set }) => set))}; seen.writes = writes; seen.file = saved(); restart() } },
    { ready: function() { return same(copied(), owned(entry())) },
      then: function() { seen.restarted = ${readAll}; seen.refused = ${runAll(settings.flatMap(({ refused = [] }) => refused))}; seen.writesAfterRefusals = writes
        seen.unchanged = same(${readAll}, seen.restarted); seen.reset = ${runAll(settings.map(({ reset }) => reset))}; seen.entry = entry(); restart() } },
    { then: function() { seen.after = ${readAll} } },`, { [shellFile]: shellJson(own) });
    let seen = await round();
    for (let rounds = 1; rounds < maxRounds && seen.slowest >= tapLimitMs; rounds++) seen = await round();
    const named = (values) => Object.fromEntries(settings.map(({ key }, i) => [key, values[i]]));
    const initial = Object.fromEntries(settings.map(({ key, initial }) => [key, initial]));
    const changed = Object.fromEntries(settings.map(({ key, value }) => [key, value]));
    assert.equal(seen.stuck, undefined);
    assert.deepEqual(named(seen.before), initial);
    assert.deepEqual(named(seen.accepted), Object.fromEntries(settings.map(({ key }) => [key, true])));
    assert.equal(seen.writes, settings.length, "one write for each change");
    assert.deepEqual(seen.file, { version: 1, plugins: [otherPlugin, { ...own, ...changed }] });
    assert.deepEqual(named(seen.restarted), changed);
    assert.deepEqual(seen.refused.filter(Boolean), []);
    assert.equal(seen.writesAfterRefusals, settings.length);
    assert.equal(seen.unchanged, true);
    assert.deepEqual(named(seen.reset), Object.fromEntries(settings.map(({ key }) => [key, true])));
    assert.deepEqual(seen.entry, { ...own, design: "card" });
    assert.deepEqual(named(seen.after), initial);
    assert.ok(seen.slowest < tapLimitMs, `a setting took ${tapLimitMs} ms or more in each of ${maxRounds} rounds, and ${seen.slowest} ms in the last`);
  });

  test("a plugin that was removed and added again takes its settings back from the copy", async () => {
    const { design, message, entry, stuck } = await runSettings(`
    { ready: function() { return s.designId === "rain" }, then: function() { seen.design = s.designId; seen.message = s.ownerMessage; seen.entry = entry() } },`,
    { [shellFile]: shellJson({ id: pluginId, enabled: true }), [copyFile]: JSON.stringify({ design: "rain", ownerMessage: "hello", openAs: "panel", enabled: false, id: "x" }) });
    assert.deepEqual({ design, message, entry, stuck },
      { design: "rain", message: "hello", entry: { id: pluginId, enabled: true, design: "rain", ownerMessage: "hello", openAs: "panel" }, stuck: undefined });
  });

  test("a setting that is saved while the copy is read wins over the copy", async () => {
    const { entry, stuck } = await runSettings(`
    { ready: function() { return copyReads > 0 }, then: function() { s.setDesign("editorial"); s.applySettingsCopy(0, '{"design":"rain","ownerMessage":"hello"}'); seen.entry = entry() } },`,
    { [shellFile]: shellJson({ id: pluginId }) });
    assert.deepEqual({ entry, stuck }, { entry: { id: pluginId, design: "editorial", openAs: "panel" }, stuck: undefined });
  });

  for (const [label, source, expected] of [
    ["is a link", (file) => { fs.writeFileSync(`${file}.real`, '{"design":"rain"}'); fs.symlinkSync(`${file}.real`, file); }, "settings-copy-skipped: not a plain file"],
    ["is larger than 64 KiB", JSON.stringify({ design: "rain", pad: "x".repeat(65536) }), "settings-copy-skipped: over 65536 bytes"],
    ["is cut off", '{"design":"rain"', ""],
    ["holds a list", '["rain"]', ""],
  ])
    test(`a copy that ${label} is not used`, async () => {
      const { design, writes, event, stuck } = await runSettings(`
    { ready: function() { return copyReads > 0 }, then: function() { seen.design = s.designId; seen.writes = writes } },`,
      { [shellFile]: shellJson({ id: pluginId }), [copyFile]: source });
      assert.deepEqual({ design, writes, event, stuck }, { design: "card", writes: 0, event: expected, stuck: undefined });
    });

  test("a shell file that is cut off for a moment keeps the settings, and the next change keeps them too", async () => {
    const { design, entry, stuck } = await runSettings(`
    { then: function() { disk.setText('{"plugins":[{"id":') ; s.localSettings.reload() } },
    { ready: elapsed(50), then: function() { seen.design = s.designId; disk.setText(${JSON.stringify(shellJson())}); s.setTwelveHour(true); seen.entry = entry() } },`,
    { [shellFile]: shellJson({ id: pluginId, design: "rain", openAs: "full" }) });
    assert.deepEqual({ design, entry, stuck }, { design: "rain", entry: { id: pluginId, design: "rain", openAs: "full", clock12: true }, stuck: undefined });
  });

  test("the design follows the theme: each theme brings its own pick back, until a pick for all themes or until it is off", async () => {
    const { picks, map, off, stuck } = await runSettings(`
    { ready: function() { return s.bootCurrentTheme === "dusk" }, then: function() { seen.picks = []; s.setDesign("rain"); s.setFollowTheme(true); theme.setText("dawn\\n") } },
    { ready: function() { return s.bootCurrentTheme === "dawn" }, then: function() { seen.picks.push(s.designId); s.setDesign("editorial"); seen.map = entry().themeDesigns; theme.setText("dusk\\n") } },
    { ready: function() { return s.bootCurrentTheme === "dusk" }, then: function() { seen.picks.push(s.designId); restart() } },
    { ready: function() { return s.bootCurrentTheme === "dusk" }, then: function() { theme.setText("dawn\\n") } },
    { ready: function() { return s.bootCurrentTheme === "dawn" }, then: function() { seen.picks.push(s.designId); s.setDesign("terminal", "all"); theme.setText("dusk\\n") } },
    { ready: function() { return s.bootCurrentTheme === "dusk" }, then: function() { seen.picks.push(s.designId); s.setDesign("rain"); s.setFollowTheme(false); s.setDesign("editorial"); theme.setText("dawn\\n") } },
    { ready: function() { return s.bootCurrentTheme === "dawn" }, then: function() { theme.setText("dusk\\n") } },
    { ready: function() { return s.bootCurrentTheme === "dusk" }, then: function() { seen.off = s.designId } },`,
    { [shellFile]: shellJson({ id: pluginId }), [themeFile]: "dusk\n" });
    assert.deepEqual({ picks, map, off, stuck }, { picks: ["rain", "rain", "editorial", "terminal"], map: { dusk: "rain", dawn: "editorial" }, off: "editorial", stuck: undefined });
  });

  test("the favorites take turns, at each lock or once a day, and a design that is gone is passed over", async () => {
    const { each, daily, next, stuck } = await runSettings(`
    { then: function() {
        function turn() { s.rotateDesign(); return s.designId }
        s.setRotateDesigns("lock"); seen.each = [turn(), turn(), turn()]
        s.setRotateDesigns("day"); seen.daily = [turn(), turn()]
        restart(); seen.daily.push(turn())
        var config = saved(); config.plugins[1].rotatedOn = "2001-01-01"; disk.setText(JSON.stringify(config)); restart(); seen.next = turn() } },`,
    { [shellFile]: shellJson({ id: pluginId, openAs: "full", favorites: ["rain", "gone", "editorial"] }) });
    assert.deepEqual({ each, daily, next, stuck },
      { each: ["rain", "editorial", "rain"], daily: ["editorial", "editorial", "editorial"], next: "rain", stuck: undefined });
  });

  test("a clip whose name has capitals can be the boot screen, is kept while it is, and frees the boot screen when it is deleted", async () => {
    const clip = "My Clip.MP4";
    const { target, names, kept, setting, saved, stuck } = await runSettings(`
    { ready: function() { return s.userDesigns.length === 1 }, then: function() {
        s.setBoot("video:${clip}"); seen.target = s.bootTarget
        seen.names = ["Custom:MyBoot", "SNAPSHOT:Rain", "Storm"].map(function(name) { s.setBoot(name); return s.bootSetting })
        s.setBoot("video:${clip}"); s.deleteDesign(s.userDesigns[0].id) } },
    { ready: function() { return s.userDesigns.length === 0 }, then: function() { s.refreshBootLists() } },
    { ready: function() { return s.bootVideos.length > 0 }, then: function() { seen.kept = s.bootVideos; s.deleteBootItem("video:${clip}"); seen.setting = s.bootSetting; seen.saved = entry().boot || "" } },
    { ready: function() { return s.bootVideos.length === 0 }, then: function() {} },`,
    { [shellFile]: shellJson({ id: pluginId, openAs: "full" }), [`.config/omarchy/lock-videos/${clip}`]: "clip",
      ".config/omarchy/lock-designs/Mine.qml": `import "../plugins/${pluginId}/designs"\n\nClipDesign { clipName: "${clip}" }\n` });
    assert.deepEqual({ target, names, kept, setting, saved, stuck },
      { target: `video:${clip}`, names: ["custom:MyBoot", "snapshot:rain", "storm"], kept: [clip], setting: "stock", saved: "", stuck: undefined });
  });
});
