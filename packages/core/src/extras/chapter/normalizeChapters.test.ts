import { expect, it } from "vitest";
import type { PictureInfo } from "../../types.js";
import { type ChapterDraft, normalizeChapters } from "./normalizeChapters.js";

it("returns an empty list for an empty input", () => {
  expect(normalizeChapters({ chapters: [] })).toEqual([]);
  expect(normalizeChapters({ chapters: [], durationMs: 1000 })).toEqual([]);
});

it("fills id and endMs from { startMs, title } alone", () => {
  const chapters = [
    { startMs: 0, title: "Intro" },
    { startMs: 1000, title: "Body" },
    { startMs: 4000, title: "Outro" },
  ];
  expect(normalizeChapters({ chapters, durationMs: 6000 })).toEqual([
    { id: "chp1", startMs: 0, endMs: 1000, title: "Intro" },
    { id: "chp2", startMs: 1000, endMs: 4000, title: "Body" },
    { id: "chp3", startMs: 4000, endMs: 6000, title: "Outro" },
  ]);
});

it("sorts by startMs and numbers generated ids in sorted order", () => {
  const chapters = [
    { startMs: 4000, title: "C" },
    { startMs: 0, title: "A" },
    { startMs: 1000, title: "B" },
  ];
  expect(normalizeChapters({ chapters, durationMs: 6000 })).toEqual([
    { id: "chp1", startMs: 0, endMs: 1000, title: "A" },
    { id: "chp2", startMs: 1000, endMs: 4000, title: "B" },
    { id: "chp3", startMs: 4000, endMs: 6000, title: "C" },
  ]);
});

it("keeps the input order of chapters sharing a startMs", () => {
  const chapters = [
    { startMs: 1000, title: "first" },
    { startMs: 0, title: "zero" },
    { startMs: 1000, title: "second" },
    { startMs: 1000, title: "third" },
  ];
  const titles = normalizeChapters({ chapters }).map((c) => c.title);
  expect(titles).toEqual(["zero", "first", "second", "third"]);
});

it("ends the last chapter at its startMs when durationMs is unknown", () => {
  const result = normalizeChapters({ chapters: [{ startMs: 0 }, { startMs: 3000 }] });
  expect(result.map((c) => c.endMs)).toEqual([3000, 3000]);
});

it.each([
  ["equal to", 3000],
  ["less than", 2999],
  ["zero", 0],
])("ends the last chapter at its startMs when durationMs is %s it", (_label, durationMs) => {
  const result = normalizeChapters({ chapters: [{ startMs: 0 }, { startMs: 3000 }], durationMs });
  expect(result.map((c) => c.endMs)).toEqual([3000, 3000]);
});

it("ends the last chapter at durationMs when it is just past startMs", () => {
  const result = normalizeChapters({ chapters: [{ startMs: 3000 }], durationMs: 3001 });
  expect(result[0]?.endMs).toBe(3001);
});

it("keeps a given endMs, preserving gaps and overlaps", () => {
  const chapters = [
    { startMs: 0, endMs: 800 },
    { startMs: 1000, endMs: 5000 },
    { startMs: 4000, endMs: 4500 },
  ];
  const result = normalizeChapters({ chapters, durationMs: 9000 });
  expect(result.map((c) => c.endMs)).toEqual([800, 5000, 4500]);
});

it("keeps a given endMs of 0 instead of treating it as missing", () => {
  const result = normalizeChapters({ chapters: [{ startMs: 0, endMs: 0 }], durationMs: 9000 });
  expect(result[0]?.endMs).toBe(0);
});

it("keeps given ids and skips generated numbers that collide with them", () => {
  const chapters = [
    { startMs: 0 },
    { startMs: 1000, id: "chp1" },
    { startMs: 2000 },
    { startMs: 3000, id: "chp3" },
    { startMs: 4000 },
    { startMs: 5000, id: "custom" },
  ];
  const result = normalizeChapters({ chapters });
  expect(result.map((c) => c.id)).toEqual(["chp2", "chp1", "chp4", "chp3", "chp5", "custom"]);
});

it("generates ids that are unique across the whole result", () => {
  const chapters = [{ startMs: 0 }, { startMs: 1 }, { startMs: 2 }, { startMs: 3, id: "chp2" }];
  const ids = normalizeChapters({ chapters }).map((c) => c.id);
  expect(ids).toEqual(["chp1", "chp3", "chp4", "chp2"]);
  expect(new Set(ids).size).toBe(ids.length);
});

it("carries title, url and picture through", () => {
  const picture: PictureInfo = {
    mimeType: "image/png",
    kind: 0,
    description: "",
    data: new Uint8Array([1]),
  };
  const chapters: ChapterDraft[] = [
    { startMs: 0, title: "T", url: "https://example.com/", picture },
  ];
  expect(normalizeChapters({ chapters, durationMs: 10 })).toEqual([
    { id: "chp1", startMs: 0, endMs: 10, title: "T", url: "https://example.com/", picture },
  ]);
});

it("does not validate times", () => {
  const result = normalizeChapters({ chapters: [{ startMs: -5, endMs: -10 }] });
  expect(result).toEqual([{ id: "chp1", startMs: -5, endMs: -10 }]);
});

it("does not mutate the input", () => {
  const chapters = [{ startMs: 2000 }, { startMs: 0, id: "x" }];
  const snapshot = structuredClone(chapters);
  const result = normalizeChapters({ chapters, durationMs: 5000 });
  expect(chapters).toEqual(snapshot);
  expect(result[0]).not.toBe(chapters[1]);
});
