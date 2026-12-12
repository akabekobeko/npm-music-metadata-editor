import { formatChapterTimecode } from "@akabeko/music-metadata-editor";
import { expect, it } from "vitest";
import { formatChapterTime } from "./formatChapterTime.js";

it("formats milliseconds as HH:MM:SS.mmm", () => {
  expect(formatChapterTime(0)).toBe("00:00:00.000");
  expect(formatChapterTime(15_000)).toBe("00:00:15.000");
  expect(formatChapterTime(111_500)).toBe("00:01:51.500");
  expect(formatChapterTime(3_723_004)).toBe("01:02:03.004");
});

it("lets the hour part grow past two digits", () => {
  expect(formatChapterTime(360_000_000)).toBe("100:00:00.000");
});

it("formats negative and non-finite values as zero and drops fractions", () => {
  expect(formatChapterTime(-1)).toBe("00:00:00.000");
  expect(formatChapterTime(Number.NaN)).toBe("00:00:00.000");
  expect(formatChapterTime(1.9)).toBe("00:00:00.001");
});

it.each([0, 999, 1000, 59_999, 3_599_999, 3_600_000, 86_399_999, 360_000_001, -5, 12.7])(
  "agrees with core's formatChapterTimecode for %d",
  (ms) => {
    expect(formatChapterTime(ms)).toBe(formatChapterTimecode(ms));
  },
);
