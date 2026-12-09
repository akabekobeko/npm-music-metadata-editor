import { expect, it } from "vitest";
import { parseChapterTimecode } from "./parseChapterTimecode.js";

it.each([
  ["00:00:00.000", 0],
  ["00:00:15.000", 15_000],
  ["00:01:51.500", 111_500],
  ["00:05:00.000", 300_000],
  ["01:02:03.004", 3_723_004],
  ["00:00:01.050", 1050],
])("parses the canonical form %s", (text, expected) => {
  expect(parseChapterTimecode(text)).toBe(expected);
});

it("parses a time without a fraction", () => {
  expect(parseChapterTimecode("00:00:15")).toBe(15_000);
  expect(parseChapterTimecode("01:00:00")).toBe(3_600_000);
});

it.each([
  ["00:00:01.5", 1500],
  ["00:00:01.50", 1500],
  ["00:00:01.500", 1500],
  ["00:00:01.05", 1050],
  ["00:00:01.005", 1005],
  ["00:00:01.0", 1000],
])("reads the fraction of %s as a decimal", (text, expected) => {
  expect(parseChapterTimecode(text)).toBe(expected);
});

it.each([
  ["00:00:01.5004", 1500],
  ["00:00:01.9999", 1999],
  ["00:00:01.0009", 1000],
  ["00:00:01.123456789", 1123],
])("drops digits past the millisecond in %s", (text, expected) => {
  expect(parseChapterTimecode(text)).toBe(expected);
});

it("accepts a comma as the decimal separator", () => {
  expect(parseChapterTimecode("00:00:01,500")).toBe(1500);
  expect(parseChapterTimecode("00:00:01,5")).toBe(1500);
});

it.each([
  ["05:00.500", 300_500],
  ["5:00", 300_000],
  ["00:15.000", 15_000],
  ["59:59.999", 3_599_999],
  ["0:0", 0],
])("accepts %s without an hour part", (text, expected) => {
  expect(parseChapterTimecode(text)).toBe(expected);
});

it("accepts hours of any width", () => {
  expect(parseChapterTimecode("1:00:00.000")).toBe(3_600_000);
  expect(parseChapterTimecode("100:00:00.000")).toBe(360_000_000);
  expect(parseChapterTimecode("0001:00:00")).toBe(3_600_000);
});

it("accepts one-digit minutes and seconds", () => {
  expect(parseChapterTimecode("0:1:2.3")).toBe(62_300);
});

it("does not range-check minutes and seconds", () => {
  expect(parseChapterTimecode("00:75:00")).toBe(4_500_000);
  expect(parseChapterTimecode("00:00:90")).toBe(90_000);
});

it("ignores surrounding whitespace", () => {
  expect(parseChapterTimecode("  00:00:15.000\t")).toBe(15_000);
});

it.each([
  "",
  " ",
  "not a time",
  "15",
  "15.000",
  "00:00:15.",
  "00:00:.5",
  "00:00:15.5.5",
  "00:00:15;500",
  "00:000:15",
  "00:00:015",
  ":00:15",
  "00::15",
  "00:00:15:00",
  "-00:00:15",
  "00:-1:15",
  "00:00:15.-5",
  "00:00:1e3",
  "0x10:00:00",
  "00:00:15.000 extra",
  "00 :00:15",
  "１２:00:00",
])("returns undefined for %j", (text) => {
  expect(parseChapterTimecode(text)).toBeUndefined();
});

it("returns undefined when the hours are too large to represent exactly", () => {
  expect(parseChapterTimecode(`${"9".repeat(20)}:00:00`)).toBeUndefined();
  expect(parseChapterTimecode(`${"9".repeat(400)}:00:00`)).toBeUndefined();
});
