import { expect, it } from "vitest";
import { formatChapterTimecode } from "./formatChapterTimecode.js";
import { parseChapterTimecode } from "./parseChapterTimecode.js";

it.each([
  [0, "00:00:00.000"],
  [1, "00:00:00.001"],
  [999, "00:00:00.999"],
  [1000, "00:00:01.000"],
  [15_000, "00:00:15.000"],
  [59_999, "00:00:59.999"],
  [60_000, "00:01:00.000"],
  [111_500, "00:01:51.500"],
  [3_599_999, "00:59:59.999"],
  [3_600_000, "01:00:00.000"],
  [3_723_004, "01:02:03.004"],
  [359_999_999, "99:59:59.999"],
])("formats %d ms as %s", (ms, expected) => {
  expect(formatChapterTimecode(ms)).toBe(expected);
});

it.each([
  [1010, "00:00:01.010"],
  [1050, "00:00:01.050"],
  [1099, "00:00:01.099"],
  [1005, "00:00:01.005"],
])("zero-pads the milliseconds of %d ms", (ms, expected) => {
  expect(formatChapterTimecode(ms)).toBe(expected);
});

it("grows the hour part from 100 hours on", () => {
  expect(formatChapterTimecode(360_000_000)).toBe("100:00:00.000");
  expect(formatChapterTimecode(3_600_000_000 + 61_001)).toBe("1000:01:01.001");
});

it("drops fractional milliseconds", () => {
  expect(formatChapterTimecode(1050.9)).toBe("00:00:01.050");
});

it("formats a negative or non-finite value as zero instead of throwing", () => {
  expect(formatChapterTimecode(-1)).toBe("00:00:00.000");
  expect(formatChapterTimecode(Number.NaN)).toBe("00:00:00.000");
  expect(formatChapterTimecode(Number.POSITIVE_INFINITY)).toBe("00:00:00.000");
});

it.each([
  0, 1, 10, 50, 99, 100, 999, 1010, 1050, 1099, 59_999, 60_000, 3_599_999, 3_600_000, 360_000_000,
  86_399_999,
])("round-trips %d ms through parseChapterTimecode", (ms) => {
  expect(parseChapterTimecode(formatChapterTimecode(ms))).toBe(ms);
});
