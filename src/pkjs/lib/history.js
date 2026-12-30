// Sleep session history kept in the phone's localStorage. The watch only holds
// ~2 hours, so every status update it sends is sampled here for the graphs and
// the Markdown export.
'use strict';

var SESSIONS_KEY = 'sleep_sessions';
var LAST_EXPORT_KEY = 'last_export';
var MAX_SESSIONS = 40;
var MAX_AGE_MS = 35 * 24 * 3600 * 1000; // covers the 30-day export range
var SAMPLE_GAP_MS = 45000;              // the watch sends several updates a minute
var MAX_BACKDATE_MS = 16 * 3600 * 1000; // how much earlier than its first message a night may have begun
var DONE_KEY = 'nights_done';           // starts of the watch's nights that need no more looking at
var MAX_DONE = 40;
var SAME_START_MS = 5000;               // starts this close are the same night: someone may start again after a minute
var GAP_MS = 3 * 60000;                 // longer without a sample: minutes were missed
var BUCKET_MS = 5 * 60000;              // resolution used for graphs and export

function load() {
  try {
    return JSON.parse(localStorage.getItem(SESSIONS_KEY) || '[]');
  } catch (err) {
    return [];
  }
}

function save(sessions) {
  var cutoff = Date.now() - MAX_AGE_MS;
  sessions = sessions.filter(function (s) { return (s.end || s.start) >= cutoff; })
    .slice(-MAX_SESSIONS);
  // Out of storage: drop the oldest night and retry rather than lose the new one.
  for (;;) {
    try {
      localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
      return;
    } catch (err) {
      if (!sessions.length) return;
      sessions.shift();
    }
  }
}

// Drops sessions by start time (deleted in the Android app). The open one is only dropped when
// `allowOpen` says nothing is being tracked: it is then a night whose end was never recorded.
function removeSessions(starts, allowOpen) {
  var sessions = load();
  var kept = sessions.filter(function (s) { return !((s.end || allowOpen) && starts.indexOf(s.start) !== -1); });
  if (kept.length !== sessions.length) save(kept);
  // Never fetched from the watch again. The app repeats its list every minute, so only new ones are stored
  starts.forEach(function (start) { if (!isDone(start)) markDone(start); });
}

function doneNights() {
  try {
    return JSON.parse(localStorage.getItem(DONE_KEY) || '[]');
  } catch (err) {
    return [];
  }
}

function isDone(start) {
  return doneNights().some(function (d) { return Math.abs(d - start) < SAME_START_MS; });
}

function markDone(start) {
  var done = doneNights().concat(start).sort(function (a, b) { return a - b; });
  localStorage.setItem(DONE_KEY, JSON.stringify(done.slice(-MAX_DONE)));
}

function lastTime(s) {
  return s.samples.length ? s.samples[s.samples.length - 1].t : s.start;
}

// The session that holds (part of) one of the watch's nights. A session's own end can't be relied on here: one
// that was never closed has none, and one that was closed late has a wrong one. Its samples can.
function sessionOf(sessions, night, now) {
  var best = null, most = -1;
  sessions.forEach(function (s) {
    var shared = Math.min(lastTime(s), night.end || now) - Math.max(s.start, night.start);
    if (Math.abs(s.start - night.start) < SAME_START_MS) shared = Infinity;
    if (shared >= 0 && shared > most) {
      best = s;
      most = shared;
    }
  });
  return best;
}

function hasGap(samples, from, to) {
  var last = from;
  for (var i = 0; i < samples.length; i++) {
    if (samples[i].t <= from) continue;
    if (samples[i].t - last > GAP_MS) return true;
    last = samples[i].t;
  }
  return to - last > GAP_MS;
}

// Whether one of the watch's nights ({start, end}, end 0 while it is being tracked) has anything the history lacks
function needsNight(night, now) {
  if (!night.start || night.start > now || now - night.start > MAX_AGE_MS || isDone(night.start)) return false;
  var s = sessionOf(load(), night, now);
  if (s && !hasGap(s.samples, Math.max(night.start, s.filled || 0), night.end || now) &&
      (night.end ? Math.abs((s.end || 0) - night.end) < GAP_MS : true)) {
    if (night.end) markDone(night.start);
    return false;
  }
  return true;
}

// Adds what the watch has of a night to the history. Samples that arrived at the time stay: they have the room noise.
// Returns whether anything changed.
function fillNight(night, samples, now) {
  var sessions = load();
  var s = sessionOf(sessions, night, now);
  if (night.end) markDone(night.start);
  if (!s && !samples.length) return false;
  if (!s) {
    s = { start: night.start, end: 0, samples: [] };
    sessions.push(s);
  } else if (s.start - night.start > GAP_MS) {
    s.start = night.start; // the phone came in later
  }
  var until = night.end || now;
  var i = 0;
  var added = samples.filter(function (p) {
    if (p.t > until + 60000) return false;
    while (i < s.samples.length && s.samples[i].t < p.t - SAMPLE_GAP_MS) i++;
    return !(i < s.samples.length && s.samples[i].t <= p.t + SAMPLE_GAP_MS);
  });
  added.forEach(function (p) { p.t = Math.min(p.t, until); });
  s.samples = s.samples.concat(added).sort(function (a, b) { return a.t - b.t; });
  var changed = added.length > 0 || (night.end !== 0 && s.end !== night.end);
  if (night.end) {
    s.end = night.end;
    s.samples = s.samples.filter(function (p) { return p.t <= night.end + 60000; });
    delete s.filled;
  } else {
    s.filled = until; // whatever is missing up to here, the watch doesn't have either
  }
  sessions.sort(function (a, b) { return a.start - b.start; });
  save(sessions);
  return changed;
}

// The 1-5 star rating of the night that just ended, given on the watch after the alarm.
// Returns false when there is no finished night to attach it to.
function setRating(stars) {
  var sessions = load();
  var last = sessions.length ? sessions[sessions.length - 1] : null;
  if (!last || !last.end) return false;
  last.rating = stars;
  save(sessions);
  return true;
}

// Ratings set in the Android app, as {start: stars}; 0 clears one. Sessions it doesn't know are skipped.
function applyRatings(ratings) {
  var sessions = load();
  var changed = false;
  sessions.forEach(function (s) {
    var stars = ratings[s.start];
    if (stars !== undefined && (s.rating || 0) !== stars) {
      s.rating = stars;
      changed = true;
    }
  });
  if (changed) save(sessions);
}

// When a session that is new to the phone began. A night that started by itself began when you fell asleep,
// before the watch app was opened for it.
function startOf(d, previous, now) {
  var start = (d.STATUS_SESSION_START || 0) * 1000;
  if (!(start < now && now - start <= MAX_BACKDATE_MS)) return now;
  return previous ? Math.min(Math.max(start, previous.end), now) : start;
}

// Called for every watch status message. Opens a session when tracking starts,
// appends at most one sample a minute, and closes the session when it stops.
// Returns true when minutes were missed since the last message.
function record(tracking, d, now) {
  var sessions = load();
  var current = sessions.length ? sessions[sessions.length - 1] : null;
  var watchStart = (d.STATUS_SESSION_START || 0) * 1000;

  // The watch is at another night by now: the open one ended while the phone was out of reach
  if (current && !current.end && current.samples.length && watchStart <= now && watchStart > lastTime(current)) {
    current.end = lastTime(current);
    save(sessions);
  }

  if (!tracking) {
    var watchEnd = (d.STATUS_SESSION_END || 0) * 1000;
    if (watchEnd > watchStart && watchEnd <= now && now - watchStart < MAX_AGE_MS && !isDone(watchStart) &&
        !(current && !current.end) && !sessionOf(sessions, { start: watchStart, end: watchEnd }, now)) {
      // A night the phone heard nothing of. Its minutes follow (see night-sync.js), but its rating may come first
      sessions.push({ start: watchStart, end: watchEnd, samples: [] });
      sessions.sort(function (a, b) { return a.start - b.start; });
      save(sessions);
      return true;
    }
    if (current && !current.end) {
      if (d.STATUS_ALARM_STATE !== undefined && d.STATUS_ALARM_STATE !== (current.alarm || 0)) {
        current.events = current.events || [];
        current.events.push({ t: now, a: d.STATUS_ALARM_STATE });
        current.alarm = d.STATUS_ALARM_STATE;
      }
      // The watch knows when it ended; the phone may only hear of it hours later
      current.end = watchEnd > current.start && watchEnd <= now ? watchEnd : now;
      save(sessions);
      return current.end - lastTime(current) > GAP_MS;
    }
    return false;
  }
  if (!current || current.end) {
    current = { start: startOf(d, current, now), end: 0, samples: [] };
    sessions.push(current);
  }
  // Cumulative for the session, so the latest message wins
  if (d.STATUS_SNOOZE_COUNT !== undefined) {
    current.snoozes = d.STATUS_SNOOZE_COUNT;
    current.snoozeSec = d.STATUS_SNOOZE_SEC || 0;
  }
  // Updates the watch could not send, cumulative since its app started: set against the gaps in the samples
  if (d.STATUS_SEND_FAILS !== undefined) {
    current.sendFails = d.STATUS_SEND_FAILS;
    current.sendBusy = d.STATUS_SEND_BUSY || 0;
  }
  // Alarm timeline: 1 = rang, 2 = snoozed, 0 = stopped; only changes are logged
  if (d.STATUS_ALARM_STATE !== undefined && d.STATUS_ALARM_STATE !== (current.alarm || 0)) {
    current.events = current.events || [];
    current.events.push({ t: now, a: d.STATUS_ALARM_STATE });
    current.alarm = d.STATUS_ALARM_STATE;
  }
  var last = current.samples[current.samples.length - 1];
  var missed = now - Math.max(lastTime(current), current.filled || 0) > GAP_MS;
  if (d.STATUS_STATE !== undefined && (!last || now - last.t >= SAMPLE_GAP_MS)) {
    current.samples.push({
      t: now,
      s: d.STATUS_STATE,
      l: d.STATUS_LIGHT_LEVEL || 0,
      hr: d.STATUS_HEART_RATE || 0,
      br: d.STATUS_BREATHING || 0, // chest breathing rate, 0 when there was none
      m: d.STATUS_VMC, // movement; undefined (left out) for watch builds that do not send it
      n: d.STATUS_SOUND_LEVEL || 0
    });
  }
  save(sessions);
  return missed;
}

function mode(values) {
  var counts = {}, best = 0, bestCount = 0;
  values.forEach(function (v) {
    counts[v] = (counts[v] || 0) + 1;
    if (counts[v] > bestCount) { best = v; bestCount = counts[v]; }
  });
  return best;
}

// Average of the values that exist (zeros count: no movement is a reading), or undefined
function averageDefined(values) {
  var v = values.filter(function (x) { return x !== undefined; });
  if (!v.length) return undefined;
  return Math.round(v.reduce(function (a, b) { return a + b; }, 0) / v.length);
}

function averageNonZero(values) {
  var nz = values.filter(function (v) { return v > 0; });
  if (!nz.length) return 0;
  return Math.round(nz.reduce(function (a, b) { return a + b; }, 0) / nz.length);
}

// Collapse per-minute samples to 5-minute buckets so a month fits in the settings page.
function bucket(session) {
  var groups = [];
  session.samples.forEach(function (p) {
    var idx = Math.floor((p.t - session.start) / BUCKET_MS);
    var g = groups[groups.length - 1];
    if (!g || g.idx !== idx) {
      g = { idx: idx, t: p.t, items: [] };
      groups.push(g);
    }
    g.items.push(p);
  });
  var samples = groups.map(function (g) {
    var items = g.items;
    return {
      t: g.t,
      s: items[items.length - 1].s,
      l: mode(items.map(function (p) { return p.l; }).filter(function (v) { return v > 0; })),
      hr: averageNonZero(items.map(function (p) { return p.hr; })),
      br: averageNonZero(items.map(function (p) { return p.br; })),
      n: averageNonZero(items.map(function (p) { return p.n; })),
      m: averageDefined(items.map(function (p) { return p.m; }))
    };
  });
  var lastT = session.samples.length ? session.samples[session.samples.length - 1].t : session.start;
  return {
    start: session.start,
    end: session.end || lastT,
    open: !session.end,
    snoozes: session.snoozes || 0,
    snoozeSec: session.snoozeSec || 0,
    events: session.events || [],
    rating: session.rating || 0,
    sendFails: session.sendFails || 0,
    sendBusy: session.sendBusy || 0,
    samples: samples
  };
}

// Bucketed sessions that have at least two samples, oldest first.
function getBucketedSessions() {
  return load().filter(function (s) { return s.samples.length >= 2; }).map(bucket);
}

// Start time of the session being tracked right now, or 0
function openSessionStart() {
  var sessions = load();
  var current = sessions.length ? sessions[sessions.length - 1] : null;
  return current && !current.end ? current.start : 0;
}

function getLastExport() {
  return parseInt(localStorage.getItem(LAST_EXPORT_KEY) || '0', 10) || 0;
}

function setLastExport(ts) {
  localStorage.setItem(LAST_EXPORT_KEY, String(ts));
}

module.exports = {
  record: record,
  needsNight: needsNight,
  fillNight: fillNight,
  removeSessions: removeSessions,
  setRating: setRating,
  applyRatings: applyRatings,
  getBucketedSessions: getBucketedSessions,
  openSessionStart: openSessionStart,
  getLastExport: getLastExport,
  setLastExport: setLastExport
};
