import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidPattern, nextRuns, normalizePattern, patternToPreset, presetToPattern } from "./check-schedule-utils";

test("normalizePattern adds the seconds field to 5-field patterns", () => {
  assert.equal(normalizePattern("30 2 * * *"), "0 30 2 * * *");
  assert.equal(normalizePattern("  0  0 */6 * * * "), "0 0 */6 * * *");
});

test("presets round-trip through patterns", () => {
  const presets = [
    { kind: "interval", hours: 1 },
    { kind: "interval", hours: 6 },
    { kind: "daily", time: "02:30" },
    { kind: "weekly", days: [1, 3, 5], time: "07:05" },
  ] as const;
  for (const preset of presets) {
    assert.deepEqual(patternToPreset(presetToPattern(preset as never)), preset);
  }
  assert.equal(presetToPattern({ kind: "interval", hours: 6 }), "0 0 */6 * * *");
  assert.equal(presetToPattern({ kind: "weekly", days: [5, 1, 1], time: "7:05" }), "0 5 7 * * 1,5");
});

test("unusual patterns stay custom", () => {
  assert.deepEqual(patternToPreset("0 15 */5 * * *"), { kind: "custom", pattern: "0 15 */5 * * *" });
  assert.deepEqual(patternToPreset("0 0 */5 * * *"), { kind: "custom", pattern: "0 0 */5 * * *" });
});

test("nextRuns follows the timezone", () => {
  const from = new Date("2026-12-09T10:00:00Z");
  const runs = nextRuns("0 0 7 * * *", "Europe/Zurich", 2, from);
  assert.deepEqual(runs?.map((d) => d.toISOString()), ["2026-12-10T06:00:00.000Z", "2026-12-11T06:00:00.000Z"]);
});

test("invalid or too frequent patterns are rejected", () => {
  assert.equal(isValidPattern("not a cron"), false);
  assert.equal(isValidPattern("* * * * * *"), false);
  assert.equal(isValidPattern("*/10 * * * * *"), false);
  assert.equal(isValidPattern("0 * * * * *"), true);
  assert.equal(isValidPattern("0 0 */6 * * *", "Not/AZone"), true);
});
