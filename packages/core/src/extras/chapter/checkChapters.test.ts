import { expect, it } from "vitest";
import { isMmeError } from "../../errors/mmeError.js";
import type { ChapterInfo } from "../../types.js";
import { checkChapters } from "./checkChapters.js";

/** Run `checkChapters` and return what it threw (or `undefined`). */
const catchError = (chapters: readonly ChapterInfo[]): unknown => {
  try {
    checkChapters(chapters);
    return undefined;
  } catch (error) {
    return error;
  }
};

it("accepts an empty list", () => {
  expect(catchError([])).toBeUndefined();
});

it("accepts valid chapters, including nested ones", () => {
  const chapters: ChapterInfo[] = [
    { id: "a", startMs: 0, endMs: 1000, subChapters: [{ id: "a1", startMs: 0, endMs: 500.5 }] },
    { id: "b", startMs: 1000, endMs: 2000 },
  ];
  expect(catchError(chapters)).toBeUndefined();
});

it("accepts a zero-length chapter (endMs === startMs)", () => {
  expect(catchError([{ id: "a", startMs: 0, endMs: 0 }])).toBeUndefined();
  expect(catchError([{ id: "a", startMs: 1500, endMs: 1500 }])).toBeUndefined();
});

it("does not check ordering, overlaps or duplicate ids", () => {
  const chapters: ChapterInfo[] = [
    { id: "a", startMs: 5000, endMs: 9000 },
    { id: "a", startMs: 0, endMs: 6000 },
  ];
  expect(catchError(chapters)).toBeUndefined();
});

it.each([
  ["NaN startMs", { startMs: Number.NaN, endMs: 1000 }],
  ["NaN endMs", { startMs: 0, endMs: Number.NaN }],
  ["Infinity startMs", { startMs: Number.POSITIVE_INFINITY, endMs: Number.POSITIVE_INFINITY }],
  ["Infinity endMs", { startMs: 0, endMs: Number.POSITIVE_INFINITY }],
  ["-Infinity startMs", { startMs: Number.NEGATIVE_INFINITY, endMs: 1000 }],
  ["negative startMs", { startMs: -1, endMs: 1000 }],
  ["negative endMs", { startMs: -2, endMs: -1 }],
  ["endMs < startMs", { startMs: 1000, endMs: 999 }],
])("rejects %s with an MmeError(invalid-tag)", (_label, times) => {
  const error = catchError([{ id: "bad", ...times }]);
  expect(isMmeError(error)).toBe(true);
  expect(isMmeError(error) && error.code).toBe("invalid-tag");
  expect((error as Error).message).toContain('"bad"');
});

it("rejects a non-number time handed over by an untyped caller", () => {
  const chapters = [{ id: "bad", startMs: "0", endMs: 1000 }] as unknown as ChapterInfo[];
  expect(isMmeError(catchError(chapters))).toBe(true);
});

it("rejects a violation inside nested subChapters", () => {
  const chapters: ChapterInfo[] = [
    {
      id: "a",
      startMs: 0,
      endMs: 1000,
      subChapters: [
        {
          id: "a1",
          startMs: 0,
          endMs: 500,
          subChapters: [{ id: "deep", startMs: 400, endMs: 300 }],
        },
      ],
    },
  ];
  const error = catchError(chapters);
  expect(isMmeError(error)).toBe(true);
  expect((error as Error).message).toContain('"deep"');
});
