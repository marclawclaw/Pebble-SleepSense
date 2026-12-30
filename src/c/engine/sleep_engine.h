#pragma once
#include <pebble.h>
#include "../model/sleep_types.h"
#include "../model/night.h"

typedef void (*SleepEngineUpdateCallback)(const SleepSession *session);

//! Initialize the sleep engine and restore persistent settings
void sleep_engine_init(void);

//! Tear down the sleep engine and save state
void sleep_engine_deinit(void);

//! Start an active sleep tracking session
void sleep_engine_start_session(void);

//! Start a session for sleep that began earlier; the minutes since come from Pebble Health
void sleep_engine_start_session_from(time_t start);

//! Stop the active sleep tracking session
void sleep_engine_stop_session(void);

//! The same, saying whether it ended by itself
void sleep_engine_end_session(bool by_itself);

//! Toggle sleep tracking session on/off
void sleep_engine_toggle_session(void);

//! Returns true if tracking session is currently active
bool sleep_engine_is_tracking(void);

//! Set when the alarm ended the night and the rating screen is about to open, so the phone knows a rating is
//! coming (and that Quiet Time must not switch the watch app away before it); cleared when a session starts
void sleep_engine_set_rating_pending(bool pending);
bool sleep_engine_rating_pending(void);

//! The last nights, oldest first; returns how many
uint8_t sleep_engine_get_nights(const NightSpan **nights);

//! `count` minutes (up to NIGHT_CHUNK) of the night that began at `start`, from its minute `offset` on, staged again
//! from Pebble Health. Cheapest when asked for in order. False when that night is not known or there is no memory
bool sleep_engine_night_minutes(int32_t start, uint16_t offset, NightMinute *out, uint16_t count);

//! Let go of the memory that takes
void sleep_engine_end_replay(void);

//! Get current sleep session pointer
const SleepSession *sleep_engine_get_session(void);

//! Provide latest sound level from phone mic (0 - 100)
void sleep_engine_update_sound(uint8_t sound_level);

//! Register a callback to be called whenever an epoch or state updates
void sleep_engine_set_update_callback(SleepEngineUpdateCallback callback);

//! Get human readable string for a sleep stage
const char *sleep_engine_stage_name(SleepStage stage);

//! Called every minute (tracking or not), e.g. to refresh a clock on screen
typedef void (*SleepEngineMinuteCallback)(void);
void sleep_engine_set_minute_callback(SleepEngineMinuteCallback callback);

//! Count a snooze of the given length against the current session
void sleep_engine_add_snooze(uint32_t seconds);

//! Chest breathing test: while on (and tracking, which is what runs the accelerometer) the raw axes are
//! averaged to about 5 a second and handed over in chunks of this many samples
#define CHEST_CHUNK_SAMPLES 30
typedef void (*SleepEngineChestCallback)(uint8_t seq, const int16_t axes[][3], uint8_t count);
void sleep_engine_set_chest_callback(SleepEngineChestCallback callback);
void sleep_engine_set_chest_capture(bool on);

//! Enable or disable each sensor; persisted and applied immediately
//! The chest breathing rate from the phone (breaths a minute, 0 for none); used for REM while it stays fresh
void sleep_engine_set_breathing(uint8_t rate);

void sleep_engine_set_sensors(bool light, bool mic, bool heart_rate);

//! Current sensor settings
const SensorSettings *sleep_engine_get_sensors(void);

//! Get human readable string for light level
const char *sleep_engine_light_name(AppLightLevel light);

//! Get color associated with a sleep stage
GColor sleep_engine_stage_color(SleepStage stage);
