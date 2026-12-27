// cc -Wall -Wextra -Werror -o /tmp/auto_start_test test/auto_start_test.c && /tmp/auto_start_test
#include <stdio.h>
#include <string.h>
#include "../src/c/model/auto_start.h"

static int s_failed, s_run;
#define CHECK(what, cond) do { s_run++; if (!(cond)) { s_failed++; printf("FAILED: %s\n", what); } } while (0)

static AutoMinute m[AUTO_NO_MOVE_MIN];
static void fill(uint16_t n, uint16_t vmc, uint8_t light, uint8_t hr, bool awake) {
  for (uint16_t i = 0; i < n; i++) m[i] = (AutoMinute){ vmc, light, hr, true, awake };
}

int main(void) {
  const uint16_t n = AUTO_LOOK_BACK_MIN;
  // Falling asleep
  fill(n, 0, 1, 0, false); m[n - 9].heart_rate = 55;
  CHECK("still, dark, one heart rate", auto_still_minutes(m, n) == AUTO_STILL_MIN);
  m[n - 9].heart_rate = 0;
  CHECK("on the bedside table", auto_still_minutes(m, n) == 0);
  fill(n, 0, 1, 55, false); m[n - 3].vmc = 200; m[n - 8].vmc = 200;
  CHECK("two small movements", auto_still_minutes(m, n) > 0);
  m[n - 12].vmc = 200;
  CHECK("three movements", auto_still_minutes(m, n) == 0);
  fill(n, 0, 1, 55, false); m[n - 1].vmc = 900;
  CHECK("a turn in bed just now", auto_still_minutes(m, n) == 0);
  fill(n, 0, 3, 55, false);
  CHECK("reading with the light on", auto_still_minutes(m, n) == 0);
  fill(n, 0, 0, 55, false);
  CHECK("light sensor unknown", auto_still_minutes(m, n) > 0);
  m[n - 5].valid = false;
  CHECK("a minute without data", auto_still_minutes(m, n) == 0);
  fill(n, 0, 1, 55, false);
  CHECK("too little history", auto_still_minutes(m, AUTO_STILL_MIN - 1) == 0);
  fill(n, 900, 1, 55, false);
  for (uint16_t i = n - AUTO_STILL_MIN; i < n; i++) m[i].vmc = 0;
  CHECK("busy until 20 minutes ago", auto_still_minutes(m, n) > 0);

  // The hours
  AutoState s = auto_default_state();
  CHECK("off at first", !s.enabled);
  CHECK("23:30", auto_in_hours(&s, 23 * 60 + 30));
  CHECK("03:00", auto_in_hours(&s, 3 * 60));
  CHECK("21:00 itself", auto_in_hours(&s, 21 * 60));
  CHECK("09:00 itself", !auto_in_hours(&s, 9 * 60));
  CHECK("15:00", !auto_in_hours(&s, 15 * 60));
  s.from_min = 13 * 60; s.to_min = 16 * 60;
  CHECK("afternoon hours", auto_in_hours(&s, 14 * 60) && !auto_in_hours(&s, 23 * 60));
  s.to_min = s.from_min;
  CHECK("all day", auto_in_hours(&s, 3 * 60));

  // Getting up
  const uint16_t h = AUTO_NO_MOVE_MIN;
  fill(h, 0, 1, 55, false);
  CHECK("asleep", !auto_should_stop(m, h, 3600, true, false));
  for (uint16_t i = h - 10; i < h; i++) m[i].awake = true;
  CHECK("ten minutes up in the night", !auto_should_stop(m, h, 3600, true, false));
  for (uint16_t i = h - 16; i < h; i++) m[i].awake = true;
  CHECK("up for 16 of 20 minutes", auto_should_stop(m, h, 3600, true, false));
  fill(h, 0, 1, 55, false);
  for (uint16_t i = h - 44; i < h; i++) m[i].heart_rate = 0;
  CHECK("44 minutes without a heart rate", !auto_should_stop(m, h, 3600, true, false));
  m[h - 45].heart_rate = 0;
  CHECK("taken off", auto_should_stop(m, h, 3600, true, false));
  fill(h, 0, 1, 0, false); m[4].vmc = 30;
  CHECK("no sensor, moved once", !auto_should_stop(m, h, 3600, false, false));
  m[4].vmc = 0;
  CHECK("no sensor, not a movement in two hours", auto_should_stop(m, h, 3600, false, false));
  fill(h, 0, 1, 55, false);
  CHECK("on the charger", auto_should_stop(m, h, 3600, true, true));
  CHECK("14 hours", auto_should_stop(m, h, AUTO_MAX_SEC, true, false));
  CHECK("just started", !auto_should_stop(m, 1, 60, true, false));

  printf("%d checks, %d failed\n", s_run, s_failed);
  return s_failed != 0;
}
