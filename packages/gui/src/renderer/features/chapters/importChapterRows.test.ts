import { expect, it } from "vitest";
import { importChapterRows } from "./importChapterRows.js";
import type { ChapterDraftRow } from "./types.js";

const current: readonly ChapterDraftRow[] = [
  { key: "k1", sourceId: "chp1", start: "00:00:00.000", title: "Intro", url: "https://a.example/" },
  { key: "k2", sourceId: "chp2", start: "00:00:15.000", title: "Verse", url: "" },
  { key: "k3", start: "00:00:30.000", title: "Added", url: "https://c.example/" },
];

const withoutKey = (rows: readonly ChapterDraftRow[]) => rows.map(({ key: _key, ...rest }) => rest);

it("replaces the list with the imported chapters, in start-time order", () => {
  const rows = importChapterRows({
    current,
    imported: [
      { startMs: 90_000, title: "Late" },
      { startMs: 60_000, title: "" },
    ],
  });
  expect(withoutKey(rows)).toEqual([
    { start: "00:01:00.000", title: "", url: "" },
    { start: "00:01:30.000", title: "Late", url: "" },
  ]);
});

it("returns no rows for an empty import", () => {
  expect(importChapterRows({ current, imported: [] })).toEqual([]);
});

it("keeps the source and url of a row that starts at the same time", () => {
  const rows = importChapterRows({
    current,
    imported: [
      { startMs: 0, title: "Opening" },
      { startMs: 15_000, title: "Verse 1" },
      { startMs: 30_000, title: "Renamed" },
    ],
  });
  expect(withoutKey(rows)).toEqual([
    { sourceId: "chp1", start: "00:00:00.000", title: "Opening", url: "https://a.example/" },
    { sourceId: "chp2", start: "00:00:15.000", title: "Verse 1", url: "" },
    { start: "00:00:30.000", title: "Renamed", url: "https://c.example/" },
  ]);
});

it("matches a current row at most once", () => {
  const rows = importChapterRows({
    current,
    imported: [
      { startMs: 0, title: "First" },
      { startMs: 0, title: "Second" },
    ],
  });
  expect(rows.map((row) => row.sourceId)).toEqual(["chp1", undefined]);
});

it("gives the imported rows new keys", () => {
  const rows = importChapterRows({ current, imported: [{ startMs: 0, title: "Intro" }] });
  expect(current.map((row) => row.key)).not.toContain(rows[0]?.key);
});
