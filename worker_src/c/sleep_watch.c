// Runs in the background while SleepSense is closed, and opens it when the wearer has fallen asleep.
// It only looks at what Pebble Health records anyway, every few minutes, so it costs little battery.
#include <pebble_worker.h>
#include "../../src/c/model/auto_start.h"

#if defined(PBL_HEALTH)

#ifndef CHECK_EVERY_MIN
#define CHECK_EVERY_MIN 5
#endif

// Not on the stack: a worker's is small
static HealthMinuteData s_records[AUTO_LOOK_BACK_MIN];
static AutoMinute s_minutes[AUTO_LOOK_BACK_MIN];

static bool prv_newest_sleep(HealthActivity activity, time_t start, time_t end, void *context) {
  *(time_t *)context = start;
  return false;
}

//! When the sleep going on now began, 0 when awake
static time_t prv_sleep_start(time_t now) {
  time_t start = now - AUTO_LOOK_BACK_MIN * 60, end = now;
  uint16_t count = (uint16_t)health_service_get_minute_history(s_records, AUTO_LOOK_BACK_MIN, &start, &end);
  // The last minute or two may not be recorded yet
  while (count > 0 && s_records[count - 1].is_invalid) count--;
  for (uint16_t i = 0; i < count; i++) {
    s_minutes[i] = (AutoMinute){
      .vmc = s_records[i].vmc,
      .light = (uint8_t)s_records[i].light,
      .heart_rate = s_records[i].heart_rate_bpm,
      .valid = !s_records[i].is_invalid,
    };
  }
  uint16_t still = auto_still_minutes(s_minutes, count);
  if (still && now - (start + count * 60) < 10 * 60) {
    return start + (count - still) * 60;
  }

  // Without a heart rate, wait until Pebble Health is sure, which takes it a bit over an hour
  if (health_service_peek_current_activities() & HealthActivitySleep) {
    time_t slept_from = 0;
    health_service_activities_iterate(HealthActivitySleep, now - 24 * 3600, now, HealthIterationDirectionPast,
                                      prv_newest_sleep, &slept_from);
    return slept_from;
  }
  return 0;
}

static void prv_check(void) {
  AutoState state;
  if (persist_read_data(PERSIST_KEY_AUTO, &state, sizeof(state)) != (int)sizeof(state) || !state.enabled ||
      state.tracking) {
    return;
  }
  time_t now = time(NULL);
  struct tm *t = localtime(&now);
  if (!t || !auto_in_hours(&state, t->tm_hour * 60 + t->tm_min) || battery_state_service_peek().is_plugged) {
    return;
  }
  time_t start = prv_sleep_start(now);
  if (!start || start < state.not_before) {
    return;
  }
  AutoRequest request = { .sleep_start = (int32_t)start, .asked_at = (int32_t)now };
  persist_write_data(PERSIST_KEY_AUTO_REQUEST, &request, sizeof(request));
  AppWorkerMessage message = { 0 };
  app_worker_send_message(0, &message); // for when the app is open already: launching it again does nothing
  worker_launch_app();
}

static void prv_tick(struct tm *tick_time, TimeUnits units_changed) {
  if (tick_time->tm_min % CHECK_EVERY_MIN == 0) {
    prv_check();
  }
}

int main(void) {
  tick_timer_service_subscribe(MINUTE_UNIT, prv_tick);
  worker_event_loop();
  tick_timer_service_unsubscribe();
}

#else // no Pebble Health on this watch, so nothing to go by: never launched

int main(void) {
  worker_event_loop();
}

#endif
