import { expect, it } from "vitest";
import type { ChapterInfo } from "../../types.js";
import { flattenChapters } from "./flattenChapters.js";

/** Build a chapter whose times are irrelevant to the flattening under test. */
const chapter = (id: string, subChapters?: readonly ChapterInfo[]): ChapterInfo => ({
  id,
  startMs: 0,
  endMs: 0,
  ...(subChapters === undefined ? {} : { subChapters }),
});

const ids = (chapters: readonly ChapterInfo[]): string[] => chapters.map((c) => c.id);

it("returns an empty list for an empty input", () => {
  expect(flattenChapters([])).toEqual([]);
});

it("returns a flat list unchanged", () => {
  const chapters = [chapter("a"), chapter("b"), chapter("c")];
  expect(flattenChapters(chapters)).toEqual(chapters);
});

it("drops the parents of a two-level tree", () => {
  const chapters = [chapter("a", [chapter("a1"), chapter("a2")]), chapter("b", [chapter("b1")])];
  expect(ids(flattenChapters(chapters))).toEqual(["a1", "a2", "b1"]);
});

it("keeps only the deepest chapters of a three-level tree", () => {
  const chapters = [
    chapter("a", [
      chapter("a1", [chapter("a1x"), chapter("a1y")]),
      chapter("a2", [chapter("a2x")]),
    ]),
  ];
  expect(ids(flattenChapters(chapters))).toEqual(["a1x", "a1y", "a2x"]);
});

it("keeps depth-first order when leaves and parents are mixed", () => {
  const chapters = [
    chapter("a"),
    chapter("b", [chapter("b1"), chapter("b2", [chapter("b2x")]), chapter("b3")]),
    chapter("c"),
  ];
  expect(ids(flattenChapters(chapters))).toEqual(["a", "b1", "b2x", "b3", "c"]);
});

it("treats a chapter with an empty subChapters list as a leaf", () => {
  const chapters = [chapter("a", []), chapter("b", [chapter("b1", [])])];
  expect(ids(flattenChapters(chapters))).toEqual(["a", "b1"]);
});

it("returns the original chapter objects without mutating the input", () => {
  const leaf = chapter("a1");
  const chapters = [chapter("a", [leaf])];
  const snapshot = structuredClone(chapters);
  expect(flattenChapters(chapters)[0]).toBe(leaf);
  expect(chapters).toEqual(snapshot);
});
