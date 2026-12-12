import { expect, it } from "vitest";
import { MAX_CHAPTER_ROWS } from "./constants.js";
import type { ChapterDraftRow } from "./types.js";
import { validateChapterDraft } from "./validateChapterDraft.js";

const rowsOf = (...starts: readonly string[]): ChapterDraftRow[] =>
  starts.map((start, index) => ({ key: `k${index}`, start, title: "", url: "" }));

it("accepts an empty list", () => {
  expect(validateChapterDraft({ rows: [] })).toEqual({
    ok: true,
    rowErrors: new Map(),
    tooMany: false,
  });
});

it("accepts distinct, readable starts in any order", () => {
  const result = validateChapterDraft({ rows: rowsOf("0:10", "0:00", "1:00:00") });
  expect(result.ok).toBe(true);
});

it("marks a row whose start cannot be read", () => {
  const result = validateChapterDraft({ rows: rowsOf("0:00", "later", "") });
  expect(result.ok).toBe(false);
  expect([...result.rowErrors]).toEqual([
    ["k1", "invalidStart"],
    ["k2", "invalidStart"],
  ]);
});

it("marks every row that shares a start, however it is written", () => {
  const result = validateChapterDraft({ rows: rowsOf("0:10", "00:00:10.000", "10", "0:11") });
  expect([...result.rowErrors]).toEqual([
    ["k0", "duplicateStart"],
    ["k1", "duplicateStart"],
    ["k2", "duplicateStart"],
  ]);
});

it("marks a row that starts at or past the end of the track", () => {
  const result = validateChapterDraft({
    rows: rowsOf("0:00", "0:59.999", "1:00", "1:01"),
    durationMs: 60_000,
  });
  expect([...result.rowErrors]).toEqual([
    ["k2", "beyondDuration"],
    ["k3", "beyondDuration"],
  ]);
});

it.each([
  ["unknown", undefined],
  ["zero", 0],
])("skips the duration check when the duration is %s", (_label, durationMs) => {
  const result = validateChapterDraft({
    rows: rowsOf("0:00", "9:00:00"),
    ...(durationMs === undefined ? {} : { durationMs }),
  });
  expect(result.ok).toBe(true);
});

it("accepts the maximum number of rows and rejects one more", () => {
  const starts = Array.from({ length: MAX_CHAPTER_ROWS + 1 }, (_, index) => String(index));
  expect(
    validateChapterDraft({ rows: rowsOf(...starts.slice(0, MAX_CHAPTER_ROWS)) }),
  ).toMatchObject({ ok: true, tooMany: false });
  expect(validateChapterDraft({ rows: rowsOf(...starts) })).toMatchObject({
    ok: false,
    tooMany: true,
  });
});
