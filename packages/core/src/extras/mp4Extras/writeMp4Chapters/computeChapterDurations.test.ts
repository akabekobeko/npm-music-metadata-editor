import { expect, it } from "vitest";
import { computeChapterDurations } from "./computeChapterDurations.js";

const chapter = (startMs: number, endMs: number) => ({ id: `c${startMs}`, startMs, endMs });

it("returns nothing for no chapters", () => {
  expect(computeChapterDurations([])).toEqual([]);
});

it("lets each chapter last until the next one starts, the last one until its end", () => {
  expect(
    computeChapterDurations([chapter(0, 1_000), chapter(1_000, 2_500), chapter(2_500, 4_000)]),
  ).toEqual([1_000, 1_500, 1_500]);
});

it("stretches a chapter over the gap before the next one", () => {
  expect(computeChapterDurations([chapter(0, 1_000), chapter(3_000, 4_000)])).toEqual([
    3_000, 1_000,
  ]);
});

it("shortens a chapter that overlaps the next one", () => {
  expect(computeChapterDurations([chapter(0, 5_000), chapter(2_000, 6_000)])).toEqual([
    2_000, 4_000,
  ]);
});

it("ignores the start of the first chapter: only the distances are kept", () => {
  expect(computeChapterDurations([chapter(5_000, 8_000), chapter(8_000, 9_000)])).toEqual([
    3_000, 1_000,
  ]);
});

it("gives a chapter without length one millisecond", () => {
  expect(
    computeChapterDurations([chapter(0, 0), chapter(0, 2_000), chapter(2_000, 2_000)]),
  ).toEqual([1, 2_000, 1]);
});

it("rounds fractional times before taking the difference", () => {
  expect(computeChapterDurations([chapter(0.4, 10), chapter(999.6, 2_000.4)])).toEqual([
    1_000, 1_000,
  ]);
});
