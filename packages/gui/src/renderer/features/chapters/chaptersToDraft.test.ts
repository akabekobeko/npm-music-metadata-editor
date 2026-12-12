import { expect, it } from "vitest";
import { chaptersToDraft } from "./chaptersToDraft.js";

it("returns no rows for no chapters", () => {
  expect(chaptersToDraft([])).toEqual([]);
});

it("turns each chapter into a row with formatted start, title and url", () => {
  const rows = chaptersToDraft([
    { id: "chp1", startMs: 0, endMs: 15_000, title: "Intro", url: "https://example.com/" },
    { id: "chp2", startMs: 15_000, endMs: 111_500 },
  ]);
  expect(rows.map(({ key: _key, ...rest }) => rest)).toEqual([
    { sourceId: "chp1", start: "00:00:00.000", title: "Intro", url: "https://example.com/" },
    { sourceId: "chp2", start: "00:00:15.000", title: "", url: "" },
  ]);
});

it("gives every row its own key", () => {
  const rows = chaptersToDraft([
    { id: "a", startMs: 0, endMs: 1 },
    { id: "b", startMs: 1, endMs: 2 },
  ]);
  expect(new Set(rows.map((row) => row.key)).size).toBe(2);
});

it("orders rows by start time, keeping the order of equal starts", () => {
  const rows = chaptersToDraft([
    { id: "late", startMs: 5000, endMs: 6000 },
    { id: "first", startMs: 0, endMs: 1000 },
    { id: "second", startMs: 0, endMs: 1000 },
  ]);
  expect(rows.map((row) => row.sourceId)).toEqual(["first", "second", "late"]);
});

it("flattens a hierarchy to its leaf chapters", () => {
  const rows = chaptersToDraft([
    {
      id: "part1",
      startMs: 0,
      endMs: 2000,
      title: "Part 1",
      subChapters: [
        { id: "a", startMs: 0, endMs: 1000, title: "A" },
        { id: "b", startMs: 1000, endMs: 2000, title: "B" },
      ],
    },
  ]);
  expect(rows.map((row) => row.title)).toEqual(["A", "B"]);
});
