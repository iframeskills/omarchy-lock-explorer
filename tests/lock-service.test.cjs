const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, describe, test } = require("node:test");
const { offscreenWindow, quickshellSkip, runProbe, themedCommons } = require("./quickshell-probe.cjs");

const sessionLock = `import QtQuick
import Quickshell
Item {
  id: lock
  default property Component surface
  property bool locked: false
  property bool secure: false
  readonly property var window: loader.item
  signal lockStateChanged
  signal secureStateChanged
  function focused() {
    var at = window ? window.contentItem.Window.window.activeFocusItem : null
    return at !== null && at.echoMode !== undefined
  }
  onLockedChanged: {
    if (locked) {
      lockStateChanged()
      Qt.callLater(function() { lock.secure = lock.locked; lock.secureStateChanged() })
    } else if (secure) {
      secure = false
      secureStateChanged()
    }
  }
  LazyLoader { id: loader; active: lock.locked; component: lock.surface }
}
`;

const desktopCommands = ["omarchy-system-wake", "omarchy-system-reboot", "omarchy-system-shutdown", "omarchy-brightness-keyboard", "omarchy-brightness-display",
  "omarchy-hyprland-session-locked", "omarchy-shell", "omarchy-theme-bg-set", "omarchy-file-select", "omarchy-launch-editor", "hyprctl", "notify-send", "systemctl",
  "udevadm", "fprintd-list", "curl", "check-face", "check-fido2"];

const serviceProbe = (steps) => `import QtQuick
import QtTest
import Quickshell
Item {
  id: rig
  property double stepAt: Date.now()
  property var seen: ({})
  property var events: []
  readonly property var lock: svc.sessionLock
  Service { id: svc; onLastEventChanged: rig.events.push(lastEvent) }
  FloatingWindow { visible: true; implicitWidth: 10; implicitHeight: 10 }
  TestEvent { id: input }
  function type(text) { for (var i = 0; i < text.length; i++) input.keyClickChar(text[i], Qt.NoModifier, -1) }
  function enter() { input.keyClick(Qt.Key_Return, Qt.NoModifier, -1) }
  function move(n) { input.mouseMove(lock.window.contentItem, 300 + n % 900, 300, -1, 0, 0) }
  function ready() { return lock.secure && lock.focused() }
  function unlocked() { return !svc.locked && !lock.locked }
  function elapsed(ms) { return function() { if (!since) since = Date.now(); if (Date.now() - since < ms) return false; since = 0; return true } }
  property real since: 0
  property var steps: [
${steps}
  ]
  Timer {
    interval: 5; repeat: true; running: true
    onTriggered: {
      var stuck = !rig.steps[0].ready()
      var hung = svc.passwordPam.active || svc.fingerprintPam.active || svc.facePam.active || svc.fido2Authenticating
      if (stuck && Date.now() - rig.stepAt < (hung ? 6000 : 20000)) return
      stop()
      if (stuck) {
        rig.seen.stuck = rig.steps.length
        rig.seen.events = rig.events
        rig.seen.hung = hung
        rig.steps = []
      } else {
        rig.steps.shift().then()
        rig.stepAt = Date.now()
      }
      if (rig.steps.length > 0) { start(); return }
      console.warn("RESULT " + JSON.stringify(rig.seen))
    }
  }
}
`;

const lockNow = "{ ready: function() { return svc.passwordPamConfigured }, then: function() { svc.beginLock() } },";
const denies = (script, options = "") => `auth [success=1 default=ignore] pam_exec.so quiet ${options} ${script}\nauth requisite pam_deny.so\nauth required pam_permit.so\n`;
const breaks = (script, options = "") => `auth required pam_exec.so quiet ${options} ${script}\n`;
const readSecret = (dir, name) => `IFS= read -r -d '' secret\necho "$secret" >> '${dir}/${name}'\n`;

const hangOnce = (script) => {
  const gate = `${script}.gate`;
  const file = `${script}.hang`;
  assert.equal(spawnSync("mkfifo", [gate]).status, 0);
  fs.writeFileSync(file, `#!/bin/bash\nmkdir '${script}.hung' && read -r -t 10 <> '${gate}'\nexit 0\n`, { mode: 0o755 });
  return file;
};

describe("the lock service with a real login check and a stand-in for the session lock", { concurrency: true, skip: quickshellSkip }, () => {
  let dir;
  before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "lock-explorer-service-")); });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  async function runService(name, steps, { pam = {}, commands = {}, edits = [], stack = denies, password = true } = {}, runs = 3) {
    const home = path.join(dir, `${name}-${runs}`);
    const pamDir = path.join(home, "pam");
    fs.mkdirSync(pamDir, { recursive: true });
    const addCheck = (id, body, text) => {
      const script = path.join(home, `${id}.sh`);
      fs.writeFileSync(script, `#!/bin/bash\n${body}`, { mode: 0o755 });
      fs.writeFileSync(path.join(pamDir, `omarchy-lock-${id}`), text(script));
    };
    if (password) addCheck("password", `${readSecret(home, "passwords")}[[ $secret == "correct horse" ]]\n`, (script) => stack(script, "expose_authtok"));
    for (const [id, { body, stack: text }] of Object.entries(pam)) addCheck(id, body(home), text);
    const calls = path.join(home, "calls");
    fs.writeFileSync(calls, "");
    const tools = Object.fromEntries(desktopCommands.map((command) => [command, `#!/bin/bash\necho "${command} $*" >> '${calls}'\n${commands[command] || "exit 1"}\n`]));
    const pamContexts = (file) => [file, /^( *)config: "omarchy-lock-/gm, `$1configDirectory: "${pamDir}"\n$1config: "omarchy-lock-`];
    const result = await runProbe(serviceProbe(steps), [
      ...offscreenWindow("ServicePreview.qml"),
      ["ServiceSessionLock.qml", "import Quickshell.Wayland\n", ""],
      ["ServiceSessionLock.qml", "  WlSessionLock {", "  StandInSessionLock {"],
      ["ServiceSessionLock.qml", "    WlSessionLockSurface {", "    FloatingWindow {\n      visible: true; implicitWidth: 1280; implicitHeight: 720"],
      ["Service.qml", "  id: root\n", "  id: root\n  property int wakes: 0\n  property int blanks: 0\n"],
      ["ServiceSessionLock.qml", "    id: wakeProcess\n", "    id: wakeProcess\n    onStarted: root.wakes += 1\n"],
      ["ServiceSessionLock.qml", "    id: blankProcess\n", "    id: blankProcess\n    onExited: root.blanks += 1\n"],
      ["ServiceSessionLock.qml", "screen && screen.name && ", "screen && "],
      ["ServiceSessionLock.qml", "    id: sessionLockStabilizeTimer\n    interval: 500\n", "    id: sessionLockStabilizeTimer\n    interval: 5\n"],
      ["ServiceAuthentication.qml", 'path: "/etc/pam.d/', `path: "${pamDir}/`],
      ["ServiceAuthentication.qml", "-f /etc/pam.d/", `-f ${pamDir}/`],
      ["ServiceAuthentication.qml", "[root.checkFaceAuthPath,", '["check-face",'],
      ["ServiceSecurityKey.qml", "[root.checkFido2AuthPath]", '["check-fido2"]'],
      pamContexts("ServiceAuthentication.qml"),
      pamContexts("ServiceSecurityKey.qml"),
      ...edits,
    ], { commons: themedCommons, tools, files: { "StandInSessionLock.qml": sessionLock } });
    if (result.hung && runs > 1) return runService(name, steps, { pam, commands, edits, stack, password }, runs - 1);
    const lines = (file) => fs.existsSync(path.join(home, file)) ? fs.readFileSync(path.join(home, file), "utf8").split("\n").filter(Boolean) : [];
    return { ...result, calls: lines("calls"), passwords: lines("passwords"), pins: lines("pins"), rounds: lines("rounds").length };
  }

  for (const [label, name, stack] of [
    ["", "denied", denies],
    [", also when the login check itself breaks", "broken", breaks],
  ])
    test(`a wrong password counts once and keeps the lock, and the right one opens it${label}`, async () => {
      const { failure, attempts, times, kept, left, passwords, stuck } = await runService(name, `
    ${lockNow}
    { ready: ready, then: function() { enter(); type("wrong"); enter() } },
    { ready: function() { return svc.failureMessage.length > 0 && !svc.passwordPam.active && ready() },
      then: function() { seen.failure = svc.failureMessage; seen.attempts = svc.failedAttempts; seen.times = svc.failureTimes.length
        seen.kept = svc.locked && lock.locked; type("correct horse"); enter(); svc.submitPassword("second") } },
    { ready: unlocked, then: function() { seen.left = [svc.enteredPassword, svc.pendingPassword, svc.failureMessage, svc.failedAttempts] } },`, { stack });
      assert.deepEqual({ failure, attempts, times, kept, left, passwords, stuck },
        { failure: "Authentication failed (1)", attempts: 1, times: 1, kept: true, left: ["", "", "", 0], passwords: ["wrong", "correct horse"], stuck: undefined });
    });

  test("the screen does not lock when the login check is not installed, because nothing could open it", async () => {
    const { accepted, locked, event } = await runService("uninstalled", `
    { ready: elapsed(50), then: function() { seen.accepted = svc.beginLock(); seen.event = svc.lastEvent; seen.locked = svc.locked } },`, { password: false });
    assert.deepEqual({ accepted, locked, event }, { accepted: false, locked: false, event: "lock-denied: missing-pam" });
  });

  test("a login check that never asks for the password is started again, and the typed password still opens the lock", async () => {
    const { attempts, passwords, stuck } = await runService("hung", `
    ${lockNow}
    { ready: ready, then: function() { type("correct horse"); enter() } },
    { ready: function() { seen.attempts = Math.max(seen.attempts || 0, svc.failedAttempts); return unlocked() }, then: function() {} },`, {
      edits: [["ServiceAuthentication.qml", "interval: 3000 *", "interval: 300 *"]],
      stack: (script) => `auth optional pam_exec.so quiet ${hangOnce(script)}\n${denies(script, "expose_authtok")}`,
    });
    assert.deepEqual({ attempts, passwords, stuck }, { attempts: 0, passwords: ["correct horse"], stuck: undefined });
  });

  test("a login check that goes away while the screen is locked counts one failure for one try", async () => {
    const { attempts, kept, stuck } = await runService("removed", `
    ${lockNow}
    { ready: ready, then: function() { svc.passwordPam.config = "gone"; type("correct horse"); enter() } },
    { ready: function() { return svc.failureMessage.length > 0 && !svc.authenticatingPassword }, then: function() {} },
    { ready: elapsed(100), then: function() { seen.attempts = svc.failedAttempts; seen.kept = svc.locked && lock.locked } },`);
    assert.deepEqual({ attempts, kept, stuck }, { attempts: 1, kept: true, stuck: undefined });
  });

  test("a fingerprint is asked for again after a miss, shows a short message, and opens the lock without a password", async () => {
    const { longest, rounds, passwords, stuck } = await runService("finger", `
    ${lockNow}
    { ready: function() { if (svc.fingerprintStatus.length > 0) seen.longest = svc.fingerprintStatus; return svc.unlocked || unlocked() && events.indexOf("unlocked") >= 0 }, then: function() {} },`, {
      commands: { "fprintd-list": "echo 'right-index-finger'" },
      pam: { fingerprint: { body: (home) => `echo round >> '${home}/rounds'\nprintf 'Place  your finger %0300d\\n' 0\n(( $(wc -l < '${home}/rounds') >= 3 ))\n`, stack: (script) => denies(script, "stdout") } },
    });
    assert.deepEqual({ rounds, passwords, stuck }, { rounds: 3, passwords: [], stuck: undefined });
    assert.equal(longest, `Place your finger ${"0".repeat(101)}…`);
  });

  for (const [label, name, stack] of [
    ["misses", "face-misses", denies],
    ["breaks", "face-breaks", breaks],
  ])
    test(`a camera that ${label} stops after five rounds, and Enter on the empty field starts it again`, async () => {
      const { paused, rounds, stuck } = await runService(name, `
    { ready: function() { return svc.passwordPamConfigured }, then: function() { svc.faceStartOverride = "always"; svc.beginLock() } },
    { ready: function() { return svc.lastEvent.indexOf("face-paused") === 0 && ready() }, then: function() { seen.paused = svc.lastEvent } },
    { ready: elapsed(350), then: function() { enter() } },
    { ready: unlocked, then: function() {} },`, {
        commands: { "check-face": "echo yes" },
        pam: { face: { body: (home) => `echo round >> '${home}/rounds'\n(( $(wc -l < '${home}/rounds') >= 6 ))\n`, stack } },
      });
      assert.deepEqual({ paused, rounds, stuck }, { paused: "face-paused after 5 misses", rounds: 6, stuck: undefined });
    });

  test("a security key gets the PIN and never the password, and gives way to the password after three wrong PINs", async () => {
    const pinRound = `
    { ready: function() { return svc.fido2NeedsPin && ready() }, then: function() { type("1234"); enter() } },
    { ready: function() { return !svc.fido2Authenticating && svc.failureMessage.length > 0 }, then: function() { seen.message = svc.failureMessage; if (svc.fido2Active) svc.requestFido2() } },`;
    const { message, mode, pins, passwords, stuck } = await runService("key", `
    ${lockNow}${pinRound.repeat(3)}
    { ready: ready, then: function() { seen.mode = svc.authMode; type("correct horse"); enter() } },
    { ready: unlocked, then: function() {} },`, {
      commands: { "check-fido2": "echo yes present" },
      pam: { fido2: { body: (home) => `${readSecret(home, "pins")}exit 1\n`, stack: (script) => denies(script, "expose_authtok") } },
    });
    assert.deepEqual({ message, mode, pins, passwords, stuck },
      { message: "Use your password", mode: "password", pins: ["1234", "1234", "1234"], passwords: ["correct horse"], stuck: undefined });
  });

  test("the keys that light a dark screen stay out of the password", async () => {
    const { dark, blocked, typed, after: later, wakes, calls, stuck } = await runService("dark", `
    ${lockNow}
    { ready: ready, then: function() { svc.wakeGraceOverride = 300; svc.runBlank(); seen.dark = svc.screenBlanked } },
    { ready: elapsed(100), then: function() { type("xy"); seen.blocked = svc.inputBlocked; seen.typed = svc.enteredPassword } },
    { ready: function() { return !svc.inputBlocked }, then: function() { type("z"); seen.after = svc.enteredPassword } },
    { ready: function() { return svc.blanks === 1 }, then: function() { seen.wakes = svc.wakes } },`);
    assert.deepEqual({ dark, blocked, typed, later, stuck }, { dark: true, blocked: true, typed: "", later: "z", stuck: undefined });
    assert.ok(calls.includes("omarchy-brightness-display off") && wakes >= 1, `${wakes} wakes, ${calls.join(", ")}`);
  });

  test("the wake command of the display runs at most once a second while the mouse and the keys are in use", async () => {
    const { took, wakes, stuck } = await runService("awake", `
    ${lockNow}
    { ready: ready, then: function() { seen.from = Date.now() } },
    { ready: function() { move(Date.now() - seen.from); if (svc.enteredPassword.length < (Date.now() - seen.from) / 100) type("a"); return Date.now() - seen.from > 1500 }, then: function() {} },
    { ready: elapsed(1100), then: function() { seen.took = Date.now() - seen.from; seen.wakes = svc.wakes } },`);
    assert.equal(stuck, undefined);
    assert.ok(wakes >= 2 && wakes <= 1 + took / 950, `${wakes} wakes in ${took} ms`);
  });

  for (const [label, name, then, until, expected] of [
    ["is kept until the second is over", "later", "", "function() { return svc.wakes === 2 }", 2],
    ["does not light a screen that went dark in the meantime", "darkened", "svc.runBlank()", "elapsed(1300)", 1],
  ])
    test(`a wake that is asked for within a second of the last one ${label}`, async () => {
      const { wakes, stuck } = await runService(name, `
    ${lockNow}
    { ready: ready, then: function() { svc.runWake(); svc.runWake(); ${then} } },
    { ready: ${until}, then: function() { seen.wakes = svc.wakes } },`);
      assert.deepEqual({ wakes, stuck }, { wakes: expected, stuck: undefined });
    });

  for (const [label, name, claim, expected] of [
    ["takes over a lock that a shell left behind", "orphan", "", true],
    ["takes over a lock whose holder stopped a minute ago", "stale", "echo other > \"$claim\"; touch -d '1 minute ago' \"$claim\"; ", true],
    ["leaves a lock alone that another copy still holds", "held", "echo other > \"$claim\"; ", false],
  ])
    test(`a shell that starts ${label}`, async () => {
      const { took, stuck } = await runService(name, `
    { ready: function() { return events.indexOf("${expected ? "secure=true" : "lock-held-elsewhere: waiting"}") >= 0 }, then: function() { seen.took = svc.lockRequested } },`,
      { commands: { "omarchy-hyprland-session-locked": `claim="$XDG_RUNTIME_DIR/omarchy-lock-explorer.lock-held"; [ -s "$claim" ] || { ${claim || ":; "}}; exit 0` } });
      assert.deepEqual({ took, stuck }, { took: expected, stuck: undefined });
    });

  test("an unlock animation holds the surface until it ends", async () => {
    const { events, stuck } = await runService("fade", `
    { ready: function() { return svc.passwordPamConfigured }, then: function() { svc.unlockOverride = "fade"; svc.unlockDurationOverride = 50; svc.beginLock() } },
    { ready: ready, then: function() { type("correct horse"); enter() } },
    { ready: function() { return svc.unlocking }, then: function() { seen.held = lock.locked } },
    { ready: unlocked, then: function() { seen.events = events.slice(-3) } },`);
    assert.equal(stuck, undefined);
    assert.deepEqual(events, ["unlocking=fade", "secure=false", "unlocked"]);
  });
});
