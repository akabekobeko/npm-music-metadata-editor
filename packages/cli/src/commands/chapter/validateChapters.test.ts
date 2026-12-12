import { CommanderError } from "commander";
import { expect, it } from "vitest";
import type { ChapterInput } from "./types.js";
import { validateChapters } from "./validateChapters.js";

/** Cast loosely-typed test input, as `JSON.parse` output would arrive. */
const input = (chapters: readonly unknown[]): readonly ChapterInput[] =>
  chapters as readonly ChapterInput[];

it("accepts an empty array", () => {
  expect(() => validateChapters([])).not.toThrow();
});

it("accepts complete chapters (v1.2 JSON)", () => {
  expect(() =>
    validateChapters([
      { id: "ch1", startMs: 0, endMs: 1000, title: "A" },
      { id: "ch2", startMs: 1000, endMs: 2000, title: "B", url: "https://example.com/" },
    ]),
  ).not.toThrow();
});

it.each<readonly [string, ChapterInput]>([
  ["neither id nor endMs", { startMs: 0, title: "A" }],
  ["only id", { id: "ch1", startMs: 0 }],
  ["only endMs", { startMs: 0, endMs: 1000 }],
  ["startMs alone", { startMs: 0 }],
])("accepts a chapter with %s", (_label, chapter) => {
  expect(() => validateChapters([chapter])).not.toThrow();
});

it("accepts chapters in any order", () => {
  expect(() =>
    validateChapters([{ startMs: 1000 }, { startMs: 500 }, { startMs: 0 }]),
  ).not.toThrow();
});

it("rejects two chapters with the same startMs", () => {
  expect(() => validateChapters([{ startMs: 0 }, { startMs: 500 }, { startMs: 0 }])).toThrow(
    'chapters[2]: duplicate "startMs" value 0',
  );
});

it.each([
  ["missing", {}],
  ["negative", { startMs: -1 }],
  ["NaN", { startMs: Number.NaN }],
  ["infinite", { startMs: Number.POSITIVE_INFINITY }],
  ["a string", { startMs: "0" }],
])("rejects a startMs that is %s", (_label, chapter) => {
  expect(() => validateChapters(input([chapter]))).toThrow(
    '"startMs" must be a finite number >= 0',
  );
});

it("accepts startMs of zero", () => {
  expect(() => validateChapters([{ startMs: 0 }])).not.toThrow();
});

it.each([
  ["empty", { id: "", startMs: 0 }],
  ["a number", { id: 1, startMs: 0 }],
  ["null", { id: null, startMs: 0 }],
])("rejects an id that is %s", (_label, chapter) => {
  expect(() => validateChapters(input([chapter]))).toThrow('"id" must be a non-empty string');
});

it("rejects duplicate ids among the given ones", () => {
  expect(() =>
    validateChapters([{ id: "dup", startMs: 0 }, { startMs: 500 }, { id: "dup", startMs: 1000 }]),
  ).toThrow('chapters[2]: duplicate "id" value "dup"');
});

it("rejects an endMs before startMs", () => {
  expect(() => validateChapters([{ startMs: 200, endMs: 100 }])).toThrow(
    '"endMs" (100) must not be less than "startMs" (200)',
  );
});

it("accepts an endMs equal to startMs, as core fills in for an open last chapter", () => {
  expect(() => validateChapters([{ startMs: 100, endMs: 100 }])).not.toThrow();
  expect(() =>
    validateChapters([{ startMs: 0, subChapters: [{ id: "a", startMs: 100, endMs: 100 }] }]),
  ).not.toThrow();
});

it.each([
  ["NaN", { startMs: 0, endMs: Number.NaN }],
  ["a string", { startMs: 0, endMs: "1000" }],
])("rejects an endMs that is %s", (_label, chapter) => {
  expect(() => validateChapters(input([chapter]))).toThrow('"endMs" must be a finite number');
});

it("rejects non-string title / url", () => {
  expect(() => validateChapters(input([{ startMs: 0, title: 1 }]))).toThrow(
    '"title" must be a string',
  );
  expect(() => validateChapters(input([{ startMs: 0, url: {} }]))).toThrow(
    '"url" must be a string',
  );
});

it("accepts complete subChapters", () => {
  expect(() =>
    validateChapters([
      {
        startMs: 0,
        subChapters: [
          { id: "a", startMs: 0, endMs: 500 },
          { id: "b", startMs: 500, endMs: 1000 },
        ],
      },
    ]),
  ).not.toThrow();
});

it("requires id and endMs inside subChapters", () => {
  expect(() =>
    validateChapters(input([{ startMs: 0, subChapters: [{ startMs: 0, endMs: 500 }] }])),
  ).toThrow('chapters[0].subChapters[0]: "id" must be a non-empty string');
  expect(() =>
    validateChapters(input([{ startMs: 0, subChapters: [{ id: "a", startMs: 0 }] }])),
  ).toThrow('chapters[0].subChapters[0]: "endMs" must be a finite number');
});

it("rejects an id shared between a chapter and a nested chapter", () => {
  expect(() =>
    validateChapters([{ id: "a", startMs: 0, subChapters: [{ id: "a", startMs: 0, endMs: 500 }] }]),
  ).toThrow('duplicate "id" value "a"');
});

it("rejects subChapters that are not an array of objects", () => {
  expect(() => validateChapters(input([{ startMs: 0, subChapters: {} }]))).toThrow(
    '"subChapters" must be an array',
  );
  expect(() => validateChapters(input([{ startMs: 0, subChapters: [null] }]))).toThrow(
    "chapters[0].subChapters[0] must be a JSON object",
  );
});

it("throws a usage error (exit code 2)", () => {
  try {
    validateChapters([{ startMs: -1 }]);
    expect.unreachable();
  } catch (error) {
    expect(error).toBeInstanceOf(CommanderError);
    expect((error as CommanderError).exitCode).toBe(2);
  }
});
