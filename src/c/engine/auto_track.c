#include "auto_track.h"
#include "sleep_engine.h"

#if defined(PBL_HEALTH)

static AutoState s_state;
static AutoMinute s_minutes[SLEEP_EPOCH_HISTORY_MAX];

static void prv_save(void) {
  persist_write_data(PERSIST_KEY_AUTO, &s_state, sizeof(s_state));
}

static void prv_apply_worker(void) {
  if (s_state.enabled && !app_worker_is_running()) {
    // The watch runs one app's worker at a time: if another app has it, the watch asks the wearer
    AppWorkerResult result = app_worker_launch();
    APP_LOG(APP_LOG_LEVEL_INFO, "Sleep worker launch: %d", (int)result);
  } else if (!s_state.enabled && app_worker_is_running()) {
    app_worker_kill();
  }
}

//! Start the night the worker asked for, if it did so just now
static void prv_take_request(void) {
  AutoRequest request;
  if (persist_read_data(PERSIST_KEY_AUTO_REQUEST, &request, sizeof(request)) != (int)sizeof(request)) {
    return;
  }
  persist_delete(PERSIST_KEY_AUTO_REQUEST);
  time_t now = time(NULL);
  if (!s_state.enabled || sleep_engine_is_tracking() || now - request.asked_at > AUTO_REQUEST_FRESH_SEC ||
      request.sleep_start > now) {
    return;
  }
  APP_LOG(APP_LOG_LEVEL_INFO, "Asleep for %d min, tracking by itself", (int)((now - request.sleep_start) / 60));
  sleep_engine_start_session_from(request.sleep_start);
}

static void prv_worker_message(uint16_t type, AppWorkerMessage *message) {
  prv_take_request();
}

void auto_track_init(void) {
  if (persist_read_data(PERSIST_KEY_AUTO, &s_state, sizeof(s_state)) != (int)sizeof(s_state)) {
    s_state = auto_default_state();
  }
  s_state.tracking = sleep_engine_is_tracking();
  app_worker_message_subscribe(prv_worker_message);
  prv_apply_worker();
  prv_take_request();
}

void auto_track_deinit(void) {
  app_worker_message_unsubscribe();
}

void auto_track_configure(bool enabled, uint16_t from_min, uint16_t to_min) {
  s_state.enabled = enabled;
  s_state.from_min = from_min % (24 * 60);
  s_state.to_min = to_min % (24 * 60);
  prv_save();
  prv_apply_worker();
}

void auto_track_started(bool by_itself) {
  s_state.tracking = true;
  s_state.by_itself = by_itself;
  prv_save();
}

void auto_track_ended(bool by_itself) {
  s_state.tracking = false;
  s_state.by_itself = false;
  s_state.not_before = (int32_t)time(NULL) + (by_itself ? 0 : AUTO_PAUSE_SEC);
  prv_save();
}

void auto_track_minute(void) {
  const SleepSession *session = sleep_engine_get_session();
  if (!s_state.by_itself || !session->is_tracking) {
    return;
  }
  bool had_heart_rate = false;
  uint16_t oldest = (session->epoch_head + SLEEP_EPOCH_HISTORY_MAX - session->epoch_count) % SLEEP_EPOCH_HISTORY_MAX;
  for (uint16_t i = 0; i < session->epoch_count; i++) {
    const SleepEpoch *e = &session->epochs[(oldest + i) % SLEEP_EPOCH_HISTORY_MAX];
    s_minutes[i] = (AutoMinute){
      .vmc = e->vmc, .heart_rate = e->heart_rate, .valid = true, .awake = e->stage == SLEEP_STAGE_AWAKE,
    };
    had_heart_rate = had_heart_rate || e->heart_rate > 0;
  }
  if (auto_should_stop(s_minutes, session->epoch_count, time(NULL) - session->session_start, had_heart_rate,
                       battery_state_service_peek().is_plugged)) {
    APP_LOG(APP_LOG_LEVEL_INFO, "Up or watch taken off, tracking ends by itself");
    sleep_engine_end_session(true);
  }
}

#else // no Pebble Health on this watch, so nothing to go by

void auto_track_init(void) {}
void auto_track_deinit(void) {}
void auto_track_configure(bool enabled, uint16_t from_min, uint16_t to_min) {}
void auto_track_started(bool by_itself) {}
void auto_track_ended(bool by_itself) {}
void auto_track_minute(void) {}

#endif
