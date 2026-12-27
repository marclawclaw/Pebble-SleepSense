#pragma once
// When tracking starts and stops by itself. Shared by the background worker (which notices sleep while the
// app is closed) and the app. Only plain C here, no Pebble calls, so test/auto_start_test.c can run it.
#include <stdbool.h>
#include <stdint.h>
#include <time.h>

#define PERSIST_KEY_AUTO 103         // AutoState, written by the app
#define PERSIST_KEY_AUTO_REQUEST 104 // AutoRequest, written by the worker

#ifndef AUTO_STILL_MIN
#define AUTO_STILL_MIN 20            // minutes of lying still that count as having fallen asleep
#endif
#define AUTO_STILL_MISSES 2          // of those, how many may have some movement
#define AUTO_STILL_VMC 50            // a still minute, as in the sleep staging
#define AUTO_RESTLESS_VMC 400        // no minute may move more than this
#ifndef AUTO_WORN_MIN
#define AUTO_WORN_MIN 35             // a heart rate this recent shows that the watch is on the wrist
#endif
#define AUTO_LOOK_BACK_MIN AUTO_WORN_MIN
#define AUTO_BRIGHT 3                // light level (AppLightLevel) from which the room is lit
#define AUTO_PAUSE_SEC (4 * 3600)    // stopped by the wearer: don't start again for this long
#define AUTO_REQUEST_FRESH_SEC 300

#define AUTO_AWAKE_WINDOW 20         // up when this many minutes
#define AUTO_AWAKE_NEEDED 16         // have at least this many awake ones
#define AUTO_NO_PULSE_MIN 45         // no heart rate for this long, after there was one: taken off
#define AUTO_NO_MOVE_MIN 120         // not a single movement for this long, and no heart rate: taken off
#define AUTO_MAX_SEC (14 * 3600)

typedef struct {
  bool enabled;
  bool tracking;       // a night is being tracked, however it was started
  bool by_itself;      // ... and it started by itself, so it also ends by itself
  uint16_t from_min;   // only between these times, in minutes since midnight
  uint16_t to_min;
  int32_t not_before;  // sleep that began before this doesn't count
} AutoState;

typedef struct {
  int32_t sleep_start;
  int32_t asked_at;
} AutoRequest;

//! One minute, oldest first in the arrays below
typedef struct {
  uint16_t vmc;
  uint8_t light;      // 0 when unknown
  uint8_t heart_rate; // 0 when there was none
  bool valid;
  bool awake;         // staged as awake (only used for stopping)
} AutoMinute;

static inline AutoState auto_default_state(void) {
  return (AutoState){ .enabled = false, .from_min = 21 * 60, .to_min = 9 * 60 };
}

//! The hours may run past midnight; the same time twice means all day
static inline bool auto_in_hours(const AutoState *state, uint16_t minute_of_day) {
  if (state->from_min == state->to_min) return true;
  if (state->from_min < state->to_min) return minute_of_day >= state->from_min && minute_of_day < state->to_min;
  return minute_of_day >= state->from_min || minute_of_day < state->to_min;
}

//! How many of the newest minutes were spent lying still in the dark with the watch on, 0 if that isn't sleep
static inline uint16_t auto_still_minutes(const AutoMinute *minutes, uint16_t count) {
  if (count < AUTO_STILL_MIN) return 0;
  uint16_t misses = 0;
  for (uint16_t i = count - AUTO_STILL_MIN; i < count; i++) {
    const AutoMinute *m = &minutes[i];
    if (!m->valid || m->vmc > AUTO_RESTLESS_VMC || m->light >= AUTO_BRIGHT) return 0;
    if (m->vmc > AUTO_STILL_VMC && ++misses > AUTO_STILL_MISSES) return 0;
  }
  // A watch on the bedside table is still too: the heart rate tells them apart
  for (uint16_t i = count > AUTO_WORN_MIN ? count - AUTO_WORN_MIN : 0; i < count; i++) {
    if (minutes[i].valid && minutes[i].heart_rate > 0) return AUTO_STILL_MIN;
  }
  return 0;
}

//! Is the night over? For one that started by itself; `count` minutes of it, the last one now
static inline bool auto_should_stop(const AutoMinute *minutes, uint16_t count, uint32_t tracked_sec,
                                    bool had_heart_rate, bool charging) {
  if (charging || tracked_sec >= AUTO_MAX_SEC) return true;
  uint16_t awake = 0, since_pulse = 0, since_move = 0;
  for (uint16_t i = 0; i < count; i++) {
    const AutoMinute *m = &minutes[i];
    if (i + AUTO_AWAKE_WINDOW >= count && m->awake) awake++;
    since_pulse = m->heart_rate > 0 ? 0 : since_pulse + 1;
    since_move = (m->vmc > 0 || m->heart_rate > 0) ? 0 : since_move + 1;
  }
  if (count >= AUTO_AWAKE_WINDOW && awake >= AUTO_AWAKE_NEEDED) return true;
  if (had_heart_rate && since_pulse >= AUTO_NO_PULSE_MIN) return true;
  return since_move >= AUTO_NO_MOVE_MIN;
}
