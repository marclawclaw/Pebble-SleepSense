// Fetches from the watch what the phone missed of a night: Bluetooth was off, the phone was away or in airplane mode.
// The watch lists its last nights and stages the minutes of one again from Pebble Health (src/c/model/night.h has
// the bytes: change both together).
'use strict';

var REPLY_MS = 8000;   // the watch answers within a second or two
var MAX_TRIES = 4;
var HEADER = 7;
var MAX_MINUTES = 24 * 60;

function u32(bytes, i) {
  return ((bytes[i] & 0xff) | (bytes[i + 1] & 0xff) << 8 | (bytes[i + 2] & 0xff) << 16 | (bytes[i + 3] & 0xff) << 24) >>> 0;
}

// [{start, end}] in ms; end is 0 while the night is being tracked
function parseNights(bytes) {
  var nights = [];
  if (!bytes || !bytes.length) return nights; // a watch with no nights sends a plain 0
  for (var i = 0; i + 8 <= bytes.length; i += 8) {
    nights.push({ start: u32(bytes, i) * 1000, end: u32(bytes, i + 4) * 1000 });
  }
  return nights;
}

// {start, offset, count, samples}: samples as in the history, only for minutes the watch has
function parseMinutes(bytes) {
  if (!bytes || bytes.length < HEADER) return null;
  var start = u32(bytes, 0);
  var offset = (bytes[4] & 0xff) | (bytes[5] & 0xff) << 8;
  var count = bytes[6] & 0xff;
  if (bytes.length < HEADER + count * 4) return null;
  var samples = [];
  for (var i = 0; i < count; i++) {
    var at = HEADER + i * 4;
    var flags = bytes[at] & 0xff;
    if (!(flags & 0x80)) continue;
    samples.push({
      t: (start - start % 60 + (offset + i + 1) * 60) * 1000, // a minute is reported when it is over
      s: flags & 3,
      l: flags >> 2 & 7,
      hr: bytes[at + 3] & 0xff,
      br: 0,
      m: (bytes[at + 1] & 0xff) | (bytes[at + 2] & 0xff) << 8,
      n: 0
    });
  }
  return { start: start * 1000, offset: offset, count: count, samples: samples };
}

// deps: send(dict), history, now(), setTimeout, clearTimeout, done(changed)
function create(deps) {
  var step = null;      // what is being waited for: {dict, tries}
  var timer = null;
  var again = false;    // asked for while busy
  var queue = [];
  var night = null;     // the one being fetched, with its samples so far
  var changed = false;

  function ask(dict) {
    step = { dict: dict, tries: 0 };
    attempt();
  }

  function attempt() {
    step.tries++;
    deps.send(step.dict);
    timer = deps.setTimeout(function () {
      if (step.tries < MAX_TRIES) attempt();
      else finish(); // out of reach again: the next contact starts over
    }, REPLY_MS);
  }

  function answered() {
    deps.clearTimeout(timer);
    step = null;
  }

  function finish() {
    step = null;
    night = null;
    queue = [];
    var had = changed;
    changed = false;
    deps.done(had);
    if (again) {
      again = false;
      request();
    }
  }

  function askMinutes() {
    ask({ NIGHT_REQUEST: night.start / 1000, NIGHT_OFFSET: night.offset });
  }

  function next() {
    night = queue.shift();
    if (!night) {
      finish();
      return;
    }
    night.offset = 0;
    night.samples = [];
    askMinutes();
  }

  function request() {
    if (step) {
      again = true;
      return;
    }
    ask({ NIGHT_LIST_REQUEST: 1 });
  }

  function onNights(bytes) {
    if (!step || !step.dict.NIGHT_LIST_REQUEST) return;
    answered();
    queue = parseNights(bytes).filter(function (n) { return deps.history.needsNight(n, deps.now()); });
    next();
  }

  function onMinutes(bytes) {
    var reply = parseMinutes(bytes);
    // An answer that comes twice (after a repeated request) is only used once
    if (!step || !night || !reply || reply.start !== night.start || reply.offset !== night.offset) return;
    answered();
    night.samples = night.samples.concat(reply.samples);
    night.offset += reply.count;
    var until = Math.min(night.end || deps.now(), night.start + MAX_MINUTES * 60000);
    if (reply.count > 0 && night.start + night.offset * 60000 < until) {
      askMinutes();
      return;
    }
    if (deps.history.fillNight(night, night.samples, deps.now())) changed = true;
    next();
  }

  return { request: request, onNights: onNights, onMinutes: onMinutes };
}

module.exports = { create: create, parseNights: parseNights, parseMinutes: parseMinutes };
