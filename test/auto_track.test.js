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
var MIN = 60000;
var now = Math.floor(Date.now() / 1000) * 1000;

function sessions() { return JSON.parse(store.sleep_sessions || '[]'); }
function message(start) { return { STATUS_STATE: 1, STATUS_SESSION_START: start === undefined ? undefined : start / 1000 }; }

test('a night that started by itself begins when you fell asleep', function () {
  store = {};
  history.record(true, message(now - 25 * MIN), now);
  assert.strictEqual(sessions()[0].start, now - 25 * MIN);
  assert.strictEqual(sessions()[0].samples[0].t, now);
});

test('watch builds that do not send a start', function () {
  store = {};
  history.record(true, message(undefined), now);
  assert.strictEqual(sessions()[0].start, now);
});

test('a start that is too old or in the future is not used', function () {
  [now - 17 * 60 * MIN, now + 5 * MIN].forEach(function (start) {
    store = {};
    history.record(true, message(start), now);
    assert.strictEqual(sessions()[0].start, now);
  });
});

test('nights never overlap', function () {
  store = {};
  history.record(true, message(now - 60 * MIN), now - 60 * MIN);
  history.record(false, {}, now - 10 * MIN);
  history.record(true, message(now - 20 * MIN), now);
  assert.strictEqual(sessions()[1].start, now - 10 * MIN);
});

test('the settings page has the new settings and still parses', function () {
  var page = require('../src/pkjs/lib/config-page');
  var html = decodeURIComponent(page.buildConfigPageUrl({
    alarm: { enabled: true, hour: 7, min: 0, window: 30, snooze: 10 }, sensors: { light: true, mic: true, hr: true },
    auto: { enabled: true, from: 1290, to: 545 }, sessions: [], lastExport: 0, now: now
  }).split(',').slice(1).join(','));
  assert.match(html, /id="autoEn" type="checkbox" checked/);
  assert.match(html, /id="autoFrom" type="time" value="21:30"/);
  assert.match(html, /id="autoTo" type="time" value="09:05"/);
  new Function(html.match(/<script>([\s\S]*)<\/script>/)[1]);
});

test('the export says when a night is left out', function () {
  var report = require('../src/pkjs/lib/report-core')();
  assert.match(report.exportMarkdown([], 'Last 7 days', now, { leftOut: 1 }), /1 night is left out/);
  assert.doesNotMatch(report.exportMarkdown([], 'Last 7 days', now), /left out/);
});
