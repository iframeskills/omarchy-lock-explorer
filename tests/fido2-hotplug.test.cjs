// Security key presence while locked: wake and retry recheck it, the hotplug
// watcher runs for the whole lock, a failed round without a PIN waits for udev
// before asking the probe, and a key plugged back in is offered to an empty
// field. The functions are lifted out of ServiceSecurityKey.qml and run against a stub
// root, the same way the other suites read the real source.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../ServiceSecurityKey.qml'), 'utf8');

function bodyAfter(marker, start = 0) {
  const at = source.indexOf(marker, start);
  assert(at >= 0, 'missing ' + marker);
  const open = source.indexOf('{', at);
  let depth = 1, end = open + 1;
  for (; depth; end++) {
    if (source[end] === '{') depth++;
    if (source[end] === '}') depth--;
  }
  return source.slice(open + 1, end - 1);
}

// The `running:` binding of a Process, up to its `command:` line.
function runningBinding(id) {
  const at = source.indexOf('id: ' + id);
  assert(at >= 0, 'missing ' + id);
  const from = source.indexOf('running:', at) + 'running:'.length;
  return source.slice(from, source.indexOf('command:', from)).trim();
}

const FUNCTIONS = {
  handleFido2Finished: 'result',
  fido2FailureChecked: '',
  countFido2Failure: '',
  startFido2: '',
  retryFido2: '',
};

function context(extra = {}) {
  const c = {
    fido2Authenticating: true, fido2NeedsPin: false, enteredPassword: '',
    fido2RoundStarted: Date.now() - 100, lockRequested: true, screenBlanked: false,
    fido2PinSubmitted: false, fido2Cue: '', fido2TokenPresent: true,
    fido2Installed: true, fido2FailurePending: false, fido2TouchMisses: 0,
    failedAttempts: 0, fido2PinAttempts: 0, fido2PinAttemptLimit: 3,
    fido2NoTouchMs: 20000, fido2TouchRetryLimit: 3, authMode: 'fido2',
    fido2Configured: true, authModeSettled: true, authenticatingPassword: false,
    failureTimes: [], failureMessage: '', fido2Status: '', fido2ProbeQueued: false,
    keyEventProbe: false, keyInsertProbe: false, lockOnKeyRemoval: false,
    wakeOnKeyInsert: false, passwordPamConfigured: true, locked: true,
    retries: 0, probes: 0, rounds: 0, wakes: 0, unlocked: false,
    Qt: { callLater(fn) { fn() } },
    PamResult: { Success: 0, Failed: 1, Error: 2 },
    sessionLock: { secure: true },
    fido2Pam: { active: false, start() { c.rounds++; return true } },
    setAuthMode(mode) {
      if (c.authMode !== mode) { c.authMode = mode; c.failureMessage = ''; c.enteredPassword = '' }
      c.authModeSettled = true
    },
    settleAuthMode() {}, finishUnlock() { c.unlocked = true }, logEvent() {},
    runWake() { c.wakes++; c.screenBlanked = false }, beginLock() {},
    refreshFido2Status() { c.probes++ },
    ...extra,
  };
  Object.defineProperty(c, 'fido2Active', { get: () => c.authMode === 'fido2' });
  Object.defineProperty(c, 'fido2Exhausted', { get: () => c.fido2PinAttempts >= c.fido2PinAttemptLimit });
  c.fido2RetryTimer = { restart() { c.retries++ } };
  c.fido2FailureSettle = { running: false, restart() { this.running = true }, stop() { this.running = false } };
  c.fido2CheckProc = { running: false };
  c.fido2CheckStdout = { text: '' };
  c.root = c;
  vm.createContext(c);
  vm.runInContext('function t(text) { return text }; String.prototype.arg = function(v) { return this.replace("%1", v) };', c);
  for (const [name, args] of Object.entries(FUNCTIONS))
    vm.runInContext(`function ${name}(${args}) {${bodyAfter('function ' + name + '(')}}`, c);
  return c;
}

const probeBody = bodyAfter('onExited:', source.indexOf('id: fido2CheckProc'));
function probeAnswers(c, present) {
  c.fido2CheckStdout.text = 'yes ' + (present ? 'present' : 'absent');
  vm.runInContext('(function(){' + probeBody + '})()', c);
}
// The settle timer firing, then its probe answering.
function settle(c, present) {
  c.fido2FailureSettle.running = false;
  probeAnswers(c, present);
}

test('wake and retry recheck presence instead of trusting the last answer', () => {
  const c = context({ fido2Authenticating: false, fido2TouchMisses: 2 });
  c.retryFido2();
  assert.equal(c.probes, 1);
  assert.equal(c.rounds, 0);
  assert.equal(c.fido2TouchMisses, 0);
});

test('a key gone while asleep is found by the wake probe, not charged', () => {
  const c = context({ fido2Authenticating: false });
  c.retryFido2();
  probeAnswers(c, false);
  assert.equal(c.rounds, 0);
  assert.equal(c.failedAttempts, 0);
  assert.equal(c.fido2Status, 'No security key found');
  assert.equal(c.authMode, 'fido2');
});

test('a failed round without a PIN waits for the settle before probing', () => {
  const c = context({ fido2Cue: 'Touch your security key' });
  c.handleFido2Finished(1);
  assert.equal(c.fido2FailurePending, true);
  assert.equal(c.fido2FailureSettle.running, true);
  assert.equal(c.probes, 0);
  assert.equal(c.failedAttempts, 0);
});

test('a probe that lands inside the settle window does not decide the failure', () => {
  const c = context({ fido2Cue: 'Touch your security key' });
  c.handleFido2Finished(1);
  probeAnswers(c, true);
  assert.equal(c.fido2FailurePending, true);
  assert.equal(c.failedAttempts, 0);
  settle(c, false);
  assert.equal(c.fido2FailurePending, false);
  assert.equal(c.failedAttempts, 0);
});

test('a key pulled mid-round keeps the no-key state from #53', () => {
  const c = context({ fido2Cue: 'Touch your security key' });
  c.handleFido2Finished(1);
  settle(c, false);
  assert.equal(c.authMode, 'fido2');
  assert.equal(c.fido2Status, 'No security key found');
  assert.equal(c.fido2TouchMisses, 0);
  assert.equal(c.failureMessage, '');
});

test('a real miss with the key still attached is counted', () => {
  const c = context({ fido2Cue: 'Touch your security key' });
  c.handleFido2Finished(1);
  settle(c, true);
  assert.equal(c.failedAttempts, 1);
  assert.equal(c.fido2TouchMisses, 1);
  assert.equal(c.retries, 1);
});

test('three real misses still hand over the password', () => {
  const c = context({ fido2Cue: 'Touch your security key' });
  for (let i = 0; i < 3; i++) {
    c.fido2Authenticating = true;
    c.handleFido2Finished(1);
    settle(c, true);
  }
  assert.equal(c.authMode, 'password');
  assert.equal(c.failureMessage, 'Too many tries');
});

test('a PIN failure is charged at once, without waiting', () => {
  const c = context({ fido2PinSubmitted: true });
  c.handleFido2Finished(1);
  assert.equal(c.fido2FailurePending, false);
  assert.equal(c.fido2PinAttempts, 1);
  assert.equal(c.fido2FailureSettle.running, false);
});

test('only a PAM success unlocks', () => {
  const c = context({ fido2Cue: 'Touch your security key' });
  c.handleFido2Finished(1);
  settle(c, false);
  assert.equal(c.unlocked, false);
  c.fido2Authenticating = true;
  c.handleFido2Finished(0);
  assert.equal(c.unlocked, true);
});

for (const [name, extra, mode] of [
  ['an empty password field', {}, 'fido2'],
  ['a partly typed password', { enteredPassword: 'hunter' }, 'password'],
  ['a password check in flight', { authenticatingPassword: true }, 'password'],
  ['a key at its PIN limit', { fido2PinAttempts: 3 }, 'password'],
]) {
  test('a key plugged back in with ' + name + ' leaves the lock on ' + mode, () => {
    const c = context({ authMode: 'password', fido2Authenticating: false, fido2TokenPresent: false, fido2TouchMisses: 3, ...extra });
    probeAnswers(c, true);
    assert.equal(c.authMode, mode);
    if (mode === 'fido2') {
      assert.equal(c.fido2TouchMisses, 0);
      assert.equal(c.rounds, 1);
    }
  });
}

test('a key already attached is not re-offered after the user picked the password', () => {
  const c = context({ authMode: 'password', fido2Authenticating: false, fido2TokenPresent: true });
  probeAnswers(c, true);
  assert.equal(c.authMode, 'password');
});

function binding(id, state) {
  const c = { ...state };
  c.root = c;
  vm.createContext(c);
  return vm.runInContext(runningBinding(id), c);
}

const locked = {
  lockRequested: true, fido2Configured: true, fido2Exhausted: false,
  fido2TokenPresent: true, fido2Authenticating: true, authenticatingPassword: false,
  enteredPassword: 'abc', authModeSettled: true, fido2Active: false,
  lockOnKeyRemoval: true, wakeOnKeyInsert: false, screenBlanked: false,
};

test('the hotplug watcher runs for the whole lock, key present or not', () => {
  assert.equal(binding('fido2HotplugWatch', locked), true);
  assert.equal(binding('fido2HotplugWatch', { ...locked, lockRequested: false }), false);
  assert.equal(binding('fido2HotplugWatch', { ...locked, fido2Exhausted: true }), false);
  assert.equal(binding('fido2HotplugWatch', { ...locked, fido2Exhausted: true, wakeOnKeyInsert: true }), true);
});

test('the removal watcher only runs unlocked, so the two never overlap', () => {
  assert.equal(binding('keyEventWatch', locked), false);
  assert.equal(binding('keyEventWatch', { ...locked, lockRequested: false }), true);
  assert.equal(binding('keyEventWatch', { ...locked, lockRequested: false, lockOnKeyRemoval: false }), false);
});

test('wake-on-insert ignores other HID devices while the key is already in', () => {
  const c = context({ fido2Authenticating: false, screenBlanked: true, wakeOnKeyInsert: true, keyInsertProbe: true, fido2TokenPresent: true });
  probeAnswers(c, true);
  assert.equal(c.wakes, 0);
  const d = context({ fido2Authenticating: false, screenBlanked: true, wakeOnKeyInsert: true, keyInsertProbe: true, fido2TokenPresent: false });
  probeAnswers(d, true);
  assert.equal(d.wakes, 1);
});

test('a flapping device cannot keep every probe answer discarded', () => {
  const c = context({ fido2Cue: 'Touch your security key', fido2ProbeReruns: 0, fido2ProbeRerunLimit: 2 });
  c.handleFido2Finished(1);
  c.fido2FailureSettle.running = false;
  let reruns = 0;
  c.fido2CheckProc = { set running(v) { if (v) reruns++ } };
  for (let i = 0; i < 5 && c.fido2FailurePending; i++) {
    c.fido2ProbeQueued = true;
    probeAnswers(c, false);
  }
  assert.equal(reruns, 2);
  assert.equal(c.fido2FailurePending, false);
  assert.equal(c.fido2ProbeReruns, 0);
});

function recorded(extra = {}) {
  const seen = { logs: [], locks: 0, settles: 0 };
  const c = context({
    logEvent(message) { seen.logs.push(message) },
    beginLock() { seen.locks++ },
    settleAuthMode() { seen.settles++ },
    ...extra,
  });
  c.seen = seen;
  vm.runInContext('Date.now = function() { return 50000 }', c);
  return c;
}

test('a round starts only when every gate is open', () => {
  const open = { fido2Authenticating: false };
  const c = recorded(open);
  c.startFido2();
  assert.equal(c.rounds, 1);
  for (const [name, change] of [
    ['not requested', (d) => { d.lockRequested = false }],
    ['not secure', (d) => { d.sessionLock.secure = false }],
    ['password mode', (d) => { d.authMode = 'password' }],
    ['not configured', (d) => { d.fido2Configured = false }],
    ['PIN limit', (d) => { d.fido2PinAttempts = 3 }],
    ['PAM busy', (d) => { d.fido2Pam.active = true }],
    ['round running', (d) => { d.fido2Authenticating = true }],
    ['screen dark', (d) => { d.screenBlanked = true }],
  ]) {
    const d = recorded(open);
    change(d);
    d.startFido2();
    assert.equal(d.rounds, 0, name);
  }
});

test('a round clears what came before it and stamps its start', () => {
  const c = recorded({ fido2Authenticating: false, fido2RoundStarted: 0, enteredPassword: 'typed',
    fido2NeedsPin: true, fido2PinSubmitted: true, fido2Cue: 'old' });
  c.startFido2();
  assert.deepEqual([c.enteredPassword, c.fido2NeedsPin, c.fido2PinSubmitted, c.fido2Cue],
    ['', false, false, '']);
  assert.deepEqual([c.fido2Status, c.fido2Authenticating, c.fido2RoundStarted],
    ['Waiting for your key…', true, 50000]);
  const d = recorded({ fido2Authenticating: false });
  d.fido2Pam.start = () => false;
  d.startFido2();
  assert.deepEqual([d.fido2Authenticating, d.fido2Status], [false, 'Could not start the key']);
});

test('a finished round resets the round state', () => {
  const c = recorded({ fido2NeedsPin: true, enteredPassword: 'x', fido2RoundStarted: 49000 });
  c.handleFido2Finished(0);
  assert.deepEqual([c.fido2Authenticating, c.fido2NeedsPin, c.enteredPassword, c.fido2RoundStarted],
    [false, false, '', 0]);
});

test('a round with no touch for the whole wait starts again uncharged', () => {
  const c = recorded({ fido2RoundStarted: 30000, fido2Status: 'Touch your security key' });
  c.handleFido2Finished(1);
  assert.deepEqual([c.retries, c.failedAttempts, c.fido2FailurePending, c.fido2Status], [1, 0, false, '']);
  assert.deepEqual(c.seen.logs, ['fido2-round again after 20000ms']);
  const unstamped = recorded({ fido2RoundStarted: 0, fido2NoTouchMs: 1 });
  unstamped.handleFido2Finished(1);
  assert.deepEqual([unstamped.retries, unstamped.fido2FailurePending], [0, true]);
  const pin = recorded({ fido2RoundStarted: 30000, fido2PinSubmitted: true });
  pin.handleFido2Finished(1);
  assert.deepEqual([pin.retries, pin.fido2PinAttempts], [0, 1]);
});

test('a round the blanking cut short is dropped quietly', () => {
  const c = recorded({ screenBlanked: true, fido2Status: 'Touch your security key' });
  c.handleFido2Finished(1);
  assert.deepEqual([c.fido2Status, c.fido2FailurePending, c.failedAttempts, c.wakes], ['', false, 0, 0]);
  assert.deepEqual(c.seen.logs, ['fido2-round dropped, screen dark']);
});

test('a key found gone clears the failure message and wakes', () => {
  const c = recorded({ fido2TokenPresent: false, failureMessage: 'old', fido2FailurePending: true });
  c.fido2FailureChecked();
  assert.deepEqual([c.failureMessage, c.wakes, c.fido2FailurePending], ['', 1, false]);
  assert.deepEqual(c.seen.logs, ['fido2-round ended, key removed']);
});

test('a counted failure is timed, reported and woken for', () => {
  const c = recorded({ fido2Status: 'Touch your security key' });
  c.countFido2Failure();
  assert.deepEqual([c.failedAttempts, c.failureTimes.length, c.failureTimes[0]], [1, 1, 50000]);
  assert.deepEqual([c.fido2Status, c.failureMessage, c.wakes], ['', 'Security key failed (1)', 1]);
});

test('a wrong PIN is not a missed touch', () => {
  const c = recorded({ fido2PinSubmitted: true });
  c.countFido2Failure();
  assert.deepEqual([c.fido2PinAttempts, c.fido2TouchMisses, c.retries, c.fido2PinSubmitted], [1, 0, 0, false]);
  const password = recorded({ authMode: 'password' });
  password.countFido2Failure();
  assert.deepEqual([password.fido2TouchMisses, password.retries], [0, 0]);
});

test('the last PIN hands over the password with its own message', () => {
  const c = recorded({ fido2PinSubmitted: true, fido2PinAttempts: 2 });
  c.countFido2Failure();
  assert.deepEqual([c.authMode, c.failureMessage, c.wakes], ['password', 'Use your password', 1]);
  assert.deepEqual(c.seen.logs, ['fido2-exhausted']);
  const touches = recorded({ fido2TouchMisses: 2 });
  touches.countFido2Failure();
  assert.deepEqual(touches.seen.logs, ['fido2-paused after 3 misses']);
});

test('a probe answer is applied and its request flags are spent', () => {
  const c = recorded({ fido2Authenticating: false, keyEventProbe: true, keyInsertProbe: true,
    fido2ProbeQueued: true, fido2ProbeReruns: 2, fido2ProbeRerunLimit: 2 });
  c.fido2CheckStdout.text = 'no absent';
  vm.runInContext('(function(){' + probeBody + '})()', c);
  assert.deepEqual([c.fido2Installed, c.fido2TokenPresent, c.keyEventProbe, c.keyInsertProbe, c.fido2ProbeQueued],
    [false, false, false, false, false]);
  probeAnswers(c, true);
  assert.equal(c.fido2Installed, true);
});

test('a probe asked for again reruns instead of answering', () => {
  const c = recorded({ fido2ProbeQueued: true, fido2ProbeReruns: 0, fido2ProbeRerunLimit: 2, fido2TokenPresent: true });
  let reruns = 0;
  c.fido2CheckProc = { set running(v) { if (v) reruns++ } };
  probeAnswers(c, false);
  assert.deepEqual([c.fido2ProbeQueued, c.fido2ProbeReruns, reruns, c.fido2TokenPresent], [false, 1, 1, true]);
});

test('a key no longer configured ends a pending failure and the key mode', () => {
  const c = recorded({ fido2Configured: false, fido2FailurePending: true });
  probeAnswers(c, true);
  assert.deepEqual([c.fido2FailurePending, c.authMode], [false, 'password']);
});

test('only a key event for the key leaving an unlocked session locks it', () => {
  const unlocked = { lockRequested: false, lockOnKeyRemoval: true, keyEventProbe: true,
    fido2TokenPresent: true, fido2Authenticating: false };
  const c = recorded(unlocked);
  probeAnswers(c, false);
  assert.equal(c.seen.locks, 1);
  assert.deepEqual(c.seen.logs, ['lock-on-key-removal']);
  for (const [name, change, present] of [
    ['no key event', { keyEventProbe: false }, false],
    ['already locked', { lockRequested: true }, false],
    ['option off', { lockOnKeyRemoval: false }, false],
    ['key was not there', { fido2TokenPresent: false }, false],
    ['key still there', {}, true],
    ['no password to come back with', { passwordPamConfigured: false }, false],
  ]) {
    const d = recorded({ ...unlocked, ...change });
    probeAnswers(d, present);
    assert.equal(d.seen.locks, 0, name);
  }
});

test('a key put in while dark wakes the lock and says so', () => {
  const c = recorded({ fido2Authenticating: false, screenBlanked: true, keyInsertProbe: true, fido2TokenPresent: false });
  probeAnswers(c, true);
  assert.ok(c.seen.logs.includes('wake-on-key-insert'));
});

test('the password mode settles, and the key mode starts a round', () => {
  const password = recorded({ authMode: 'password', fido2Authenticating: false, fido2TokenPresent: true });
  probeAnswers(password, true);
  assert.deepEqual([password.seen.settles, password.rounds], [1, 0]);
  const key = recorded({ fido2Authenticating: false, fido2TokenPresent: true });
  probeAnswers(key, true);
  assert.deepEqual([key.seen.settles, key.rounds], [0, 1]);
});
