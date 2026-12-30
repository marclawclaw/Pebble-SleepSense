// node --test test/
'use strict';
var test = require('node:test');
var assert = require('node:assert');

var store = {};
global.localStorage = {
  getItem: function (k) { return k in store ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); }
};
var history = require('../src/pkjs/lib/history');
var nightSync = require('../src/pkjs/lib/night-sync');
var MIN = 60000;
var bed = Math.floor(Date.now() / MIN) * MIN - 12 * 60 * MIN + 17000; // not on a whole minute

function sessions() { return JSON.parse(store.sleep_sessions || '[]'); }
function status(start, end) {
  return { STATUS_STATE: 1, STATUS_VMC: 5, STATUS_SOUND_LEVEL: 30, STATUS_SESSION_START: start / 1000, STATUS_SESSION_END: (end || 0) / 1000 };
}
function live(from, to, start) { for (var t = from; t <= to; t += MIN) history.record(true, status(start), t); }

// A watch that answers right away. `lose` drops that many answers first
function watch(nights, lose) {
  var w = { asked: 0, dones: [], timers: [], now: 0 };
  function bytes32(v) { return [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24]; }
  w.sync = nightSync.create({
    send: function (dict) {
      w.asked++;
      if (lose-- > 0) return;
      if (dict.NIGHT_LIST_REQUEST) {
        var list = [];
        nights.forEach(function (n) { list = list.concat(bytes32(n.start / 1000), bytes32(n.end / 1000)); });
        Promise.resolve().then(function () { w.sync.onNights(list); });
        return;
      }
      var out = bytes32(dict.NIGHT_REQUEST).concat([dict.NIGHT_OFFSET & 255, dict.NIGHT_OFFSET >> 8, 60]);
      for (var i = 0; i < 60; i++) {
        var at = Math.floor(dict.NIGHT_REQUEST / 60) * MIN + (dict.NIGHT_OFFSET + i + 1) * MIN;
        out = out.concat(at <= w.now ? [0x80 | 1 << 2 | 2, 7, 0, 55] : [0, 0, 0, 0]);
      }
      Promise.resolve().then(function () { w.sync.onMinutes(out); w.sync.onMinutes(out); }); // twice: must not matter
    },
    history: history,
    now: function () { return w.now; },
    setTimeout: function (f) { w.timers.push(f); return w.timers.length - 1; },
    clearTimeout: function (i) { w.timers[i] = null; },
    done: function (changed) { w.dones.push(changed); }
  });
  w.run = async function (now) {
    w.now = now;
    w.sync.request();
    for (var i = 0; i < 400; i++) await null;
  };
  return w;
}
function gaps(s) {
  var worst = 0;
  for (var i = 1; i < s.samples.length; i++) worst = Math.max(worst, s.samples[i].t - s.samples[i - 1].t);
  return worst;
}

test('the bytes of the watch', function () {
  // The same as in test/night_test.c
  var r = nightSync.parseMinutes([0x1E, 0xF0, 0x54, 0x6A, 0x2C, 0x01, 2, 0x86, 0x34, 0x12, 58, 0, 0, 0, 0]);
  assert.strictEqual(r.start, 0x6A54F01E * 1000);
  assert.strictEqual(r.offset, 300);
  assert.strictEqual(r.count, 2);
  assert.deepStrictEqual(r.samples, [{ t: (Math.floor(0x6A54F01E / 60) + 301) * MIN, s: 2, l: 1, hr: 58, br: 0, m: 0x1234, n: 0 }]);
  assert.strictEqual(nightSync.parseMinutes([1, 2, 3]), null);
  assert.deepStrictEqual(nightSync.parseNights(0), []);
});

test('airplane mode from the middle of the night until after it', async function () {
  store = {};
  var up = bed + 480 * MIN;
  live(bed, bed + 237 * MIN, bed);
  assert.strictEqual(history.record(false, status(bed, up), up + 90 * MIN), true);
  assert.strictEqual(sessions()[0].end, up, 'ends when the night did, not when the phone heard of it');
  var w = watch([{ start: bed, end: up }]);
  await w.run(up + 90 * MIN);
  var s = sessions();
  assert.strictEqual(s.length, 1);
  assert.ok(gaps(s[0]) <= 2 * MIN);
  assert.ok(up - s[0].samples[s[0].samples.length - 1].t < 2 * MIN);
  assert.strictEqual(s[0].samples[10].n, 30, 'minutes that arrived at the time are kept');
  assert.ok(Math.abs(s[0].samples.length - 481) <= 2);
  assert.deepStrictEqual(w.dones, [true]);
  var asked = w.asked;
  await w.run(up + 100 * MIN);
  assert.strictEqual(w.asked, asked + 1, 'only the list the second time');
});

test('a night the phone heard nothing of, rated before its minutes arrive', async function () {
  store = {};
  var before = bed - 24 * 60 * MIN, up = bed + 400 * MIN;
  live(before, before + 300 * MIN, before);
  history.record(false, status(before, before + 300 * MIN), before + 300 * MIN);
  assert.strictEqual(history.record(false, status(bed, up), up + 5 * MIN), true);
  assert.ok(history.setRating(4));
  await watch([{ start: before, end: before + 300 * MIN }, { start: bed, end: up }]).run(up + 5 * MIN);
  var s = sessions();
  assert.strictEqual(s.length, 2);
  assert.strictEqual(s[0].rating, undefined);
  assert.strictEqual(s[1].rating, 4);
  assert.strictEqual(s[1].start, bed);
  assert.strictEqual(s[1].end, up);
  assert.ok(s[1].samples.length >= 398);
});

test('back in the middle of the night', async function () {
  store = {};
  live(bed, bed + 60 * MIN, bed);
  assert.strictEqual(history.record(true, status(bed), bed + 180 * MIN), true);
  var w = watch([{ start: bed, end: 0 }]);
  await w.run(bed + 180 * MIN);
  assert.strictEqual(sessions()[0].end, 0);
  assert.ok(gaps(sessions()[0]) <= 2 * MIN);
  assert.strictEqual(history.record(true, status(bed), bed + 181 * MIN), false);
  live(bed + 182 * MIN, bed + 200 * MIN, bed);
  history.record(false, status(bed, bed + 200 * MIN), bed + 200 * MIN);
  assert.strictEqual(sessions()[0].end, bed + 200 * MIN);
});

test('one night open on the phone while the watch is at the next', async function () {
  store = {};
  var up = bed + 200 * MIN, next = bed + 400 * MIN;
  live(bed, bed + 100 * MIN, bed);
  live(next, next + 10 * MIN, next);
  assert.strictEqual(sessions().length, 2);
  await watch([{ start: bed, end: up }, { start: next, end: 0 }]).run(next + 10 * MIN);
  var s = sessions();
  assert.strictEqual(s.length, 2);
  assert.strictEqual(s[0].end, up);
  assert.ok(up - s[0].samples[s[0].samples.length - 1].t < 2 * MIN);
  assert.strictEqual(s[1].end, 0);
});

test('a night closed too late by an older version is put right', async function () {
  store = {};
  var up = bed + 480 * MIN;
  live(bed, bed + 237 * MIN, bed);
  history.record(false, {}, bed + 700 * MIN);
  assert.strictEqual(sessions()[0].end, bed + 700 * MIN);
  await watch([{ start: bed, end: up }]).run(bed + 701 * MIN);
  assert.strictEqual(sessions()[0].end, up);
  assert.ok(sessions()[0].samples.length > 470);
});

test('a deleted night stays deleted', async function () {
  store = {};
  var up = bed + 100 * MIN;
  live(bed, up, bed);
  history.record(false, status(bed, up), up);
  history.removeSessions([bed], true);
  history.record(false, status(bed, up), up + MIN);
  await watch([{ start: bed, end: up }]).run(up + MIN);
  assert.strictEqual(sessions().length, 0);
});

test('started again a minute after a false start', async function () {
  store = {};
  var again = bed + 2 * MIN, up = again + 300 * MIN;
  live(bed, bed + MIN, bed);
  history.record(false, status(bed, bed + MIN), bed + MIN);
  live(again, again + 60 * MIN, again);
  history.record(false, status(again, up), up + MIN);
  await watch([{ start: bed, end: bed + MIN }, { start: again, end: up }]).run(up + MIN);
  var s = sessions();
  assert.strictEqual(s.length, 2);
  assert.strictEqual(s[0].end, bed + MIN);
  assert.strictEqual(s[1].start, again);
  assert.ok(s[1].samples.length >= 298);
});

test('a complete night is not fetched', async function () {
  store = {};
  var up = bed + 100 * MIN;
  live(bed, up, bed);
  assert.strictEqual(history.record(false, status(bed, up), up), false);
  var w = watch([{ start: bed, end: up }]);
  await w.run(up);
  assert.strictEqual(w.asked, 1);
  assert.deepStrictEqual(w.dones, [false]);
});

test('lost answers are asked for again, and it gives up when the watch is gone', async function () {
  store = {};
  var up = bed + 100 * MIN;
  var w = watch([{ start: bed, end: up }], 2);
  await w.run(up);
  for (var k = 0; k < 2; k++) {
    w.timers.pop()();
    for (var i = 0; i < 200; i++) await null;
  }
  assert.strictEqual(sessions().length, 1);
  store = {};
  w = watch([], 99);
  await w.run(up);
  while (w.timers.length && w.dones.length === 0) w.timers.pop()();
  assert.deepStrictEqual(w.dones, [false]);
  assert.strictEqual(w.asked, 4);
});
