// cc -Wall -Wextra -Werror -o /tmp/night_test test/night_test.c && /tmp/night_test
#include <stdio.h>
#include "../src/c/model/night.h"

static int s_failed, s_run;
#define CHECK(what, cond) do { s_run++; if (!(cond)) { s_failed++; printf("FAILED: %s\n", what); } } while (0)

int main(void) {
  // The same bytes as in test/night_sync.test.js
  NightMinute minutes[2] = { night_minute_pack(2, 1, 0x1234, 58), { { 0, 0, 0, 0 } } };
  uint8_t out[NIGHT_HEADER + sizeof(minutes)];
  uint16_t length = night_write_chunk(out, 0x6A54F01E, 300, minutes, 2);
  const uint8_t expected[] = { 0x1E, 0xF0, 0x54, 0x6A, 0x2C, 0x01, 2, 0x86, 0x34, 0x12, 58, 0, 0, 0, 0 };
  CHECK("length", length == sizeof(expected));
  CHECK("bytes", memcmp(out, expected, sizeof(expected)) == 0);
  CHECK("a night is 8 bytes", sizeof(NightSpan) == 8);
  CHECK("minutes begin on the minute", night_minute_time(0x6A54F01E, 0) % 60 == 0);
  CHECK("and count on from there", night_minute_time(125, 3) == 300);
  CHECK("fits the outbox", NIGHT_HEADER + NIGHT_CHUNK * sizeof(NightMinute) <= 256);
  printf("%d checks, %d failed\n", s_run, s_failed);
  return s_failed != 0;
}
