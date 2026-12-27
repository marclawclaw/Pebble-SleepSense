#pragma once
#include <pebble.h>
#include "../model/auto_start.h"

//! Starts the background worker if it is wanted, and the night if the worker opened the app for that.
//! Call after sleep_engine_init().
void auto_track_init(void);
void auto_track_deinit(void);

//! From the settings on the phone; times in minutes since midnight
void auto_track_configure(bool enabled, uint16_t from_min, uint16_t to_min);

//! Tracking started or ended. `by_itself`: not by the wearer
void auto_track_started(bool by_itself);
void auto_track_ended(bool by_itself);

//! Call every minute while tracking: ends a night that started by itself once the wearer is up
void auto_track_minute(void);
