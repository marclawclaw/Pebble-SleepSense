#pragma once
// A night as it is sent to a phone that missed it. src/pkjs/lib/night-sync.js reads the same bytes: change both together.
// Only plain C here, no Pebble calls, so test/night_test.c can run it.
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#define NIGHTS_MAX 8            // nights the watch remembers
#define NIGHT_CHUNK 60          // minutes in one message
#define NIGHT_MINUTES_MAX (24 * 60)

typedef struct {
  int32_t start;
  int32_t end;                  // 0 while it is being tracked
} NightSpan;

//! One minute. Four bytes: flags, movement (low byte first), heart rate
typedef struct {
  uint8_t bytes[4];
} NightMinute;

#define NIGHT_VALID 0x80        // clear when Pebble Health has nothing for this minute

static inline NightMinute night_minute_pack(uint8_t stage, uint8_t light, uint16_t vmc, uint8_t heart_rate) {
  return (NightMinute){ { (uint8_t)(NIGHT_VALID | (light & 7) << 2 | (stage & 3)),
                          (uint8_t)(vmc & 0xff), (uint8_t)(vmc >> 8), heart_rate } };
}

//! When minute `offset` of a night begins: Pebble Health counts whole minutes of the clock
static inline int32_t night_minute_time(int32_t start, uint16_t offset) {
  return start - start % 60 + (int32_t)offset * 60;
}

#define NIGHT_HEADER 7          // start (4 bytes, low first), offset (2), how many minutes follow (1)

//! The message with `count` minutes; returns its length
static inline uint16_t night_write_chunk(uint8_t *out, int32_t start, uint16_t offset, const NightMinute *minutes,
                                         uint8_t count) {
  for (int i = 0; i < 4; i++) out[i] = (uint8_t)((uint32_t)start >> (8 * i));
  out[4] = (uint8_t)(offset & 0xff);
  out[5] = (uint8_t)(offset >> 8);
  out[6] = count;
  memcpy(&out[NIGHT_HEADER], minutes, count * sizeof(NightMinute));
  return NIGHT_HEADER + count * sizeof(NightMinute);
}
