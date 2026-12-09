import { expect, it } from "vitest";
import { selectMp4Chapters } from "./selectMp4Chapters.js";
import type { Mp4ChapterReadResult, QuickTimeChapterReadResult } from "./types.js";

/** A format that is absent from the file. */
const ABSENT: Mp4ChapterReadResult = { found: false, chapters: [], warnings: [] };

/** Build a Nero result from `[startMs, title]` pairs. */
const nero = (...entries: [number, string][]): Mp4ChapterReadResult => ({
  found: true,
  chapters: entries.map(([startMs, title]) => ({ startMs, title })),
  warnings: [],
});

/** Build a QuickTime result from `[startMs, endMs, title]` triples. */
const quickTime = (...entries: [number, number, string][]): QuickTimeChapterReadResult => ({
  found: true,
  chapters: entries.map(([startMs, endMs, title]) => ({ startMs, endMs, title })),
  warnings: [],
  pictureTrackIds: [],
});

/** QuickTime absent, no picture track. */
const NO_QUICKTIME: QuickTimeChapterReadResult = { ...ABSENT, pictureTrackIds: [] };

it("returns no chapters and no warnings when neither format is present", () => {
  expect(selectMp4Chapters({ nero: ABSENT, quickTime: NO_QUICKTIME, durationMs: 1_000 })).toEqual({
    chapters: [],
    warnings: [],
  });
});

it("adopts QuickTime when it is the only format, keeping its end times", () => {
  const result = selectMp4Chapters({
    nero: ABSENT,
    quickTime: quickTime([0, 900, "One"], [1_000, 1_800, "Two"]),
    durationMs: 5_000,
  });
  expect(result).toEqual({
    chapters: [
      { id: "chp1", startMs: 0, endMs: 900, title: "One" },
      { id: "chp2", startMs: 1_000, endMs: 1_800, title: "Two" },
    ],
    warnings: [],
  });
});

it("adopts Nero when it is the only format, closing chapters from the next start and the duration", () => {
  const result = selectMp4Chapters({
    nero: nero([0, "One"], [1_000, "Two"]),
    quickTime: NO_QUICKTIME,
    durationMs: 5_000,
  });
  expect(result).toEqual({
    chapters: [
      { id: "chp1", startMs: 0, endMs: 1_000, title: "One" },
      { id: "chp2", startMs: 1_000, endMs: 5_000, title: "Two" },
    ],
    warnings: [],
  });
});

it("ends the last Nero chapter at its own start when the duration is unknown or not later", () => {
  const args = { nero: nero([0, "One"], [1_000, "Two"]), quickTime: NO_QUICKTIME };
  expect(selectMp4Chapters(args).chapters[1]?.endMs).toBe(1_000);
  expect(selectMp4Chapters({ ...args, durationMs: 500 }).chapters[1]?.endMs).toBe(1_000);
});

it("adopts QuickTime without a warning when both formats agree", () => {
  const result = selectMp4Chapters({
    nero: nero([0, "Nero one"], [1_000, "Nero two"]),
    quickTime: quickTime([0, 1_000, "QT one"], [1_000, 5_000, "QT two"]),
    durationMs: 5_000,
  });
  expect(result.chapters.map((chapter) => chapter.title)).toEqual(["QT one", "QT two"]);
  expect(result.warnings).toEqual([]);
});

it("adopts QuickTime with a warning when it has more chapters than Nero", () => {
  const result = selectMp4Chapters({
    nero: nero([0, "Nero one"]),
    quickTime: quickTime([0, 1_000, "QT one"], [1_000, 5_000, "QT two"]),
  });
  expect(result.chapters.map((chapter) => chapter.title)).toEqual(["QT one", "QT two"]);
  expect(result.warnings).toEqual([
    {
      severity: "warn",
      code: "mp4-chapter-mismatch",
      message:
        "Nero and QuickTime chapters disagree (Nero has 1, QuickTime has 2); using QuickTime",
    },
  ]);
});

it("adopts Nero with a warning when it has more chapters than QuickTime", () => {
  const result = selectMp4Chapters({
    nero: nero([0, "Nero one"], [1_000, "Nero two"], [2_000, "Nero three"]),
    quickTime: quickTime([0, 1_000, "QT one"], [1_000, 5_000, "QT two"]),
    durationMs: 5_000,
  });
  expect(result.chapters).toEqual([
    { id: "chp1", startMs: 0, endMs: 1_000, title: "Nero one" },
    { id: "chp2", startMs: 1_000, endMs: 2_000, title: "Nero two" },
    { id: "chp3", startMs: 2_000, endMs: 5_000, title: "Nero three" },
  ]);
  expect(result.warnings).toEqual([
    {
      severity: "warn",
      code: "mp4-chapter-mismatch",
      message: "Nero and QuickTime chapters disagree (Nero has 3, QuickTime has 2); using Nero",
    },
  ]);
});

it("warns when the counts match but a start time differs", () => {
  const result = selectMp4Chapters({
    nero: nero([0, "One"], [1_500, "Two"]),
    quickTime: quickTime([0, 1_000, "One"], [1_000, 5_000, "Two"]),
  });
  expect(result.chapters[1]?.startMs).toBe(1_000);
  expect(result.warnings).toEqual([
    {
      severity: "warn",
      code: "mp4-chapter-mismatch",
      message: "Nero and QuickTime chapters disagree (start times differ); using QuickTime",
    },
  ]);
});

it("tolerates start times that round one millisecond apart", () => {
  const result = selectMp4Chapters({
    nero: nero([0, "One"], [1_139, "Two"]),
    quickTime: quickTime([0, 1_140, "One"], [1_140, 5_000, "Two"]),
  });
  expect(result.warnings).toEqual([]);
});

it("compares start times regardless of the order Nero stores them in", () => {
  const result = selectMp4Chapters({
    nero: nero([1_000, "Two"], [0, "One"]),
    quickTime: quickTime([0, 1_000, "One"], [1_000, 5_000, "Two"]),
  });
  expect(result.warnings).toEqual([]);
});

it("does not report a mismatch against a format that could not be read", () => {
  const broken = {
    severity: "warn",
    code: "mp4-chapter-malformed",
    message: "QuickTime chapters (text track): skipped, the timescale is 0",
  } as const;
  const result = selectMp4Chapters({
    nero: nero([0, "One"]),
    quickTime: { found: false, chapters: [], warnings: [broken], pictureTrackIds: [] },
  });
  expect(result.chapters.map((chapter) => chapter.title)).toEqual(["One"]);
  expect(result.warnings).toEqual([broken]);
});

it("sorts adopted Nero chapters by start time and numbers them in that order", () => {
  const result = selectMp4Chapters({
    nero: nero([2_000, "c"], [0, "a"], [1_000, "b"], [1_000, "b2"]),
    quickTime: NO_QUICKTIME,
    durationMs: 3_000,
  });
  expect(result.chapters).toEqual([
    { id: "chp1", startMs: 0, endMs: 1_000, title: "a" },
    { id: "chp2", startMs: 1_000, endMs: 1_000, title: "b" },
    { id: "chp3", startMs: 1_000, endMs: 2_000, title: "b2" },
    { id: "chp4", startMs: 2_000, endMs: 3_000, title: "c" },
  ]);
});

it("omits an empty title", () => {
  const result = selectMp4Chapters({
    nero: ABSENT,
    quickTime: quickTime([0, 1_000, ""], [1_000, 2_000, "Named"]),
  });
  expect(result.chapters).toEqual([
    { id: "chp1", startMs: 0, endMs: 1_000 },
    { id: "chp2", startMs: 1_000, endMs: 2_000, title: "Named" },
  ]);
});

it("flags a chapter picture track with its own code", () => {
  const result = selectMp4Chapters({
    nero: ABSENT,
    quickTime: { ...quickTime([0, 1_000, "One"]), pictureTrackIds: [3] },
  });
  expect(result.warnings).toEqual([
    {
      severity: "info",
      code: "mp4-chapter-pictures",
      message: "chapter pictures (track 3) are not read; rewriting the chapters discards them",
    },
  ]);
});

it("flags a chapter picture track even when Nero is adopted", () => {
  const result = selectMp4Chapters({
    nero: nero([0, "One"], [1_000, "Two"]),
    quickTime: { ...quickTime([0, 5_000, "Stale"]), pictureTrackIds: [3, 4] },
  });
  expect(result.chapters).toHaveLength(2);
  expect(result.warnings.map((warning) => warning.code)).toEqual([
    "mp4-chapter-mismatch",
    "mp4-chapter-pictures",
  ]);
  expect(result.warnings[1]?.message).toContain("track 3, 4");
});

it("passes the warnings of both readers through, Nero first", () => {
  const neroWarning = { severity: "warn", code: "mp4-chapter-malformed", message: "n" } as const;
  const quickTimeWarning = {
    severity: "warn",
    code: "mp4-chapter-truncated",
    message: "q",
  } as const;
  const result = selectMp4Chapters({
    nero: { ...nero([0, "One"]), warnings: [neroWarning] },
    quickTime: { ...quickTime([0, 1_000, "One"]), warnings: [quickTimeWarning] },
  });
  expect(result.warnings).toEqual([neroWarning, quickTimeWarning]);
});
