// Model a native property that changes without notifying its QML binding,
// as WlSessionLock.locked does on normal unlock in Quickshell 0.3.2.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '../ServiceSessionLock.qml'), 'utf8');

function bodyAfter(marker) {
  const at = source.indexOf(marker);
  assert(at >= 0, 'missing ' + marker);
  const open = source.indexOf('{', at);
  let depth = 1, end = open + 1;
  for (; depth; end++) {
    if (source[end] === '{') depth++;
    if (source[end] === '}') depth--;
  }
  return source.slice(open + 1, end - 1);
}

function locker() {
  const queued = [];
  const calls = [];
  const record = (name) => (...args) => calls.push(args.length ? name + ' ' + args.join(' ') : name);
  const c = {
    sessionLock: { locked: false, secure: false },
    unlockTimer: { stop: record('unlockTimer.stop') }, clipFailsafe: { stop: record('clipFailsafe.stop') },
    sessionLockStabilizeTimer: { stop: record('sessionLockStabilizeTimer.stop') },
    pendingSessionLockTimer: { stop: record('pendingSessionLockTimer.stop') },
    clipUnlocking: false, unlockPlayback: false, unlocking: false, unlockAuthorized: false,
    pendingAwayReport: null, pendingSessionLock: false, motionReduced: true, faceStart: 'wake',
    logEvent: record('log'), startFingerprint: record('startFingerprint'), startFido2: record('startFido2'),
    startFace: record('startFace'), sendAwayReport: record('sendAwayReport'),
    commitClipWallpaper: record('commitClipWallpaper'), playSting: record('playSting'),
    resetAuthenticationState() {}, runWake() {}, askBootRotationHelperRemoval: record('askBootRotationHelperRemoval'),
    Qt: { callLater(fn) { queued.push(fn); } },
  };
  c.root = c;
  c.calls = calls;
  Object.defineProperty(c, 'secure', { get: () => c.sessionLock.secure });
  const values = { lockStateRevision: 0, lockRequested: false };
  const cache = new Map();
  let reading = null;
  for (const prop of Object.keys(values)) {
    Object.defineProperty(c, prop, {
      get() { if (reading) reading.add(prop); return values[prop]; },
      set(value) {
        if (value === values[prop]) return;
        values[prop] = value;
        for (const [name, entry] of cache) if (entry.deps.has(prop)) cache.delete(name);
      },
    });
  }
  vm.createContext(c);
  for (const name of ['locked', 'holdsLock']) {
    const body = bodyAfter('readonly property bool ' + name + ':');
    Object.defineProperty(c, name, { get() {
      if (!cache.has(name)) {
        const outer = reading;
        reading = new Set();
        const value = vm.runInContext('(function() {' + body + '})()', c);
        cache.set(name, { value, deps: reading });
        reading = outer;
      }
      return cache.get(name).value;
    } });
  }
  for (const name of ['refreshLockState', 'releaseLock']) {
    c[name] = vm.runInContext('(function() {' + bodyAfter('function ' + name + '(') + '})', c);
  }
  c.secureChanged = () => vm.runInContext(bodyAfter('onSecureStateChanged:'), c);
  c.flush = () => { while (queued.length) queued.shift()(); };
  return c;
}

function acquire(c) {
  c.lockRequested = true;
  c.sessionLock.locked = true;
  c.sessionLock.secure = true;
  c.secureChanged();
  c.flush();
  assert.equal(c.locked, true);
  assert.equal(c.holdsLock, true);
}

test('release clears both cached bindings without a native locked notification', () => {
  const c = locker();
  acquire(c);
  // finishUnlock clears the request and authorizes the release.
  c.lockRequested = false;
  c.unlockAuthorized = true;
  assert.equal(c.locked, true);
  c.sessionLock.secure = false;
  c.releaseLock();
  assert.equal(c.locked, false);
  assert.equal(c.holdsLock, false);
});

test('secure change refreshes after the native manager finishes updating', () => {
  const c = locker();
  acquire(c);
  c.lockRequested = false;
  assert.equal(c.locked, true);
  c.sessionLock.secure = false;
  c.secureChanged();
  // The signal is delivered before the native locked getter changes.
  c.sessionLock.locked = false;
  assert.equal(c.locked, true);
  c.flush();
  assert.equal(c.locked, false);
  assert.equal(c.holdsLock, false);
});

test('repeated lock and unlock cycles leave the next lock available', () => {
  const c = locker();
  for (let i = 0; i < 3; i++) {
    acquire(c);
    c.lockRequested = false;
    c.unlockAuthorized = true;
    assert.equal(c.locked, true);
    c.sessionLock.secure = false;
    c.releaseLock();
    assert.equal(c.locked, false);
    assert.equal(c.holdsLock, false);
  }
});

test('a release nobody authenticated for leaves the session locked', () => {
  const c = locker();
  acquire(c);
  // What a design emitting unlockFinished() on its own amounts to.
  c.releaseLock();
  assert.equal(c.sessionLock.locked, true);
  assert.equal(c.locked, true);
  // And a release that was authorized is spent once used.
  c.lockRequested = false;
  c.unlockAuthorized = true;
  c.releaseLock();
  assert.equal(c.sessionLock.locked, false);
  assert.equal(c.unlockAuthorized, false);
});

test('the lock surface takes unlockFinished from a design only during a clip unlock', () => {
  assert.match(source, /onUnlockFinished: if \(root\.clipUnlocking\) root\.releaseLock\(\)/);
  assert.match(bodyAfter('function finishUnlock('), /unlockAuthorized = true/);
});

test('a requested lock reads as locked before the compositor confirms it', () => {
  const c = locker();
  assert.equal(c.locked, false);
  c.lockRequested = true;
  assert.equal(c.locked, true);
  assert.equal(c.holdsLock, false);
});

test('the native locked state alone still counts as held', () => {
  const c = locker();
  assert.equal(c.holdsLock, false);
  c.sessionLock.locked = true;
  c.refreshLockState();
  assert.equal(c.locked, true);
  assert.equal(c.holdsLock, true);
  c.sessionLock.locked = false;
  c.sessionLock.secure = true;
  c.refreshLockState();
  assert.equal(c.locked, true);
  assert.equal(c.holdsLock, true);
});

test('an authorized release ends every unlock state and reports once', () => {
  const c = locker();
  acquire(c);
  Object.assign(c, { lockRequested: false, unlockAuthorized: true, clipUnlocking: true,
    unlockPlayback: true, unlocking: true, pendingAwayReport: 'away' });
  c.calls.length = 0;
  c.releaseLock();
  assert.deepEqual([c.clipUnlocking, c.unlockPlayback, c.unlocking, c.pendingAwayReport], [false, false, false, null]);
  assert.deepEqual(c.calls, ['unlockTimer.stop', 'clipFailsafe.stop', 'log unlocked', 'sendAwayReport away', 'commitClipWallpaper']);
  c.flush();
  assert.equal(c.calls.at(-1), 'askBootRotationHelperRemoval');
});

test('a release without a clip plays the sting unless motion is reduced', () => {
  const c = locker();
  acquire(c);
  Object.assign(c, { lockRequested: false, unlockAuthorized: true, motionReduced: false });
  c.calls.length = 0;
  c.releaseLock();
  assert.deepEqual(c.calls, ['unlockTimer.stop', 'clipFailsafe.stop', 'log unlocked', 'playSting']);
});

test('a refused release is logged and stops nothing', () => {
  const c = locker();
  acquire(c);
  Object.assign(c, { unlocking: true, unlockPlayback: true });
  c.calls.length = 0;
  c.releaseLock();
  assert.deepEqual(c.calls, ['log unlock-refused (no authentication)']);
  assert.deepEqual([c.unlocking, c.unlockPlayback], [true, true]);
});

test('a secure lock starts the authenticators and ends the pending lock', () => {
  for (const faceStart of ['wake', 'always']) {
    const c = locker();
    Object.assign(c, { faceStart, pendingSessionLock: true });
    c.sessionLock.secure = true;
    c.secureChanged();
    assert.equal(c.pendingSessionLock, false);
    assert.deepEqual(c.calls, ['log secure=true', 'sessionLockStabilizeTimer.stop', 'pendingSessionLockTimer.stop',
      'startFingerprint', ...(faceStart === 'always' ? ['startFace'] : []), 'startFido2']);
  }
  const c = locker();
  c.pendingSessionLock = true;
  c.secureChanged();
  assert.deepEqual([c.pendingSessionLock, c.calls], [true, ['log secure=false']]);
});
