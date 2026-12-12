import type { ChapterInfo } from "@mme/ipc";
import { describe, expect, it } from "vitest";
import { flattenChapters, hasChapterHierarchy } from "./flattenChapters.js";

const nested: readonly ChapterInfo[] = [
  {
    id: "part1",
    startMs: 0,
    endMs: 2000,
    title: "Part 1",
    subChapters: [
      { id: "a", startMs: 0, endMs: 1000, title: "A" },
      {
        id: "b",
        startMs: 1000,
        endMs: 2000,
        subChapters: [{ id: "b1", startMs: 1000, endMs: 2000, title: "B1" }],
      },
    ],
  },
  { id: "c", startMs: 2000, endMs: 3000, title: "C", subChapters: [] },
];

describe("flattenChapters", () => {
  it("returns a flat list unchanged", () => {
    const flat: readonly ChapterInfo[] = [
      { id: "a", startMs: 0, endMs: 1000 },
      { id: "b", startMs: 1000, endMs: 2000 },
    ];
    expect(flattenChapters(flat)).toEqual(flat);
  });

  it("keeps only the leaf chapters, depth first", () => {
    expect(flattenChapters(nested).map((chapter) => chapter.id)).toEqual(["a", "b1", "c"]);
  });
});

describe("hasChapterHierarchy", () => {
  it("is false for a flat list and for empty subChapters", () => {
    expect(hasChapterHierarchy([])).toBe(false);
    expect(hasChapterHierarchy([{ id: "c", startMs: 0, endMs: 1, subChapters: [] }])).toBe(false);
  });

  it("is true when a chapter has nested chapters", () => {
    expect(hasChapterHierarchy(nested)).toBe(true);
  });
});
