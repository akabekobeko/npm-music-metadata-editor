import { expect, it } from "vitest";
import { describeChapterNotes } from "./describeChapterNotes.js";
import type { ChapterDialogSupport, ChapterDraftRow } from "./types.js";

const rowsFrom = (count: number, firstStartSeconds = 0): ChapterDraftRow[] =>
  Array.from({ length: count }, (_, index) => ({
    key: `k${index}`,
    start: String(firstStartSeconds + index),
    title: "",
    url: "",
  }));

const id3v2: ChapterDialogSupport = {
  formatName: "MP3",
  urlEditable: true,
  firstChapterStartsAtZero: false,
};
const vorbis: ChapterDialogSupport = { ...id3v2, formatName: "FLAC", maxChapters: 999 };
const mp4: ChapterDialogSupport = {
  formatName: "M4A",
  urlEditable: false,
  cappedCopy: { name: "Nero list", maxCount: 255 },
  firstChapterStartsAtZero: true,
};

it("reports nothing when everything is kept", () => {
  expect(describeChapterNotes({ rows: rowsFrom(3), support: id3v2, hasHierarchy: false })).toEqual(
    [],
  );
  expect(describeChapterNotes({ rows: [], support: mp4, hasHierarchy: false })).toEqual([]);
});

it("reports chapters past the format's limit", () => {
  expect(
    describeChapterNotes({ rows: rowsFrom(999), support: vorbis, hasHierarchy: false }),
  ).toEqual([]);
  expect(
    describeChapterNotes({ rows: rowsFrom(1000), support: vorbis, hasHierarchy: false }),
  ).toEqual([{ kind: "maxChapters", maxCount: 999 }]);
});

it("reports chapters past the limit of the capped copy", () => {
  expect(describeChapterNotes({ rows: rowsFrom(255), support: mp4, hasHierarchy: false })).toEqual(
    [],
  );
  expect(describeChapterNotes({ rows: rowsFrom(256), support: mp4, hasHierarchy: false })).toEqual([
    { kind: "cappedCopy", name: "Nero list", maxCount: 255 },
  ]);
});

it("reports a first chapter that does not start at zero, where it will be read back at zero", () => {
  expect(describeChapterNotes({ rows: rowsFrom(2, 5), support: mp4, hasHierarchy: false })).toEqual(
    [{ kind: "firstNotAtZero" }],
  );
  expect(
    describeChapterNotes({ rows: rowsFrom(2, 5), support: id3v2, hasHierarchy: false }),
  ).toEqual([]);
});

it("ignores unreadable starts when looking for the first chapter", () => {
  const rows: ChapterDraftRow[] = [{ key: "bad", start: "soon", title: "", url: "" }];
  expect(describeChapterNotes({ rows, support: mp4, hasHierarchy: false })).toEqual([]);
});

it("reports the hierarchy the flat list replaces", () => {
  expect(describeChapterNotes({ rows: rowsFrom(2), support: id3v2, hasHierarchy: true })).toEqual([
    { kind: "hierarchyLost" },
  ]);
});
