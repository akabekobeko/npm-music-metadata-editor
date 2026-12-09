import { expect, it } from "vitest";
import type { ChapterInfo } from "../../../types.js";
import { chaptersToVorbisComment } from "./chaptersToVorbisComment.js";
import { vorbisCommentToChapters } from "./vorbisCommentToChapters.js";

/** Render entries as `KEY=VALUE` lines for compact assertions. */
const lines = (chapters: readonly ChapterInfo[]): string[] =>
  chaptersToVorbisComment(chapters).map(({ key, value }) => `${key}=${value}`);

it("returns no entries for an empty list", () => {
  expect(chaptersToVorbisComment([])).toEqual([]);
});

it("writes the time, then NAME, then URL, numbered from 001", () => {
  const chapters: ChapterInfo[] = [
    { id: "a", startMs: 0, endMs: 15_000, title: "Intro", url: "https://example.com/" },
    { id: "b", startMs: 15_000, endMs: 60_000, title: "Creating a new production" },
  ];
  expect(lines(chapters)).toEqual([
    "CHAPTER001=00:00:00.000",
    "CHAPTER001NAME=Intro",
    "CHAPTER001URL=https://example.com/",
    "CHAPTER002=00:00:15.000",
    "CHAPTER002NAME=Creating a new production",
  ]);
});

it("omits NAME and URL when title and url are missing or empty", () => {
  const chapters: ChapterInfo[] = [
    { id: "a", startMs: 0, endMs: 1000 },
    { id: "b", startMs: 1000, endMs: 2000, title: "", url: "" },
    { id: "c", startMs: 2000, endMs: 3000, url: "https://example.com/c" },
  ];
  expect(lines(chapters)).toEqual([
    "CHAPTER001=00:00:00.000",
    "CHAPTER002=00:00:01.000",
    "CHAPTER003=00:00:02.000",
    "CHAPTER003URL=https://example.com/c",
  ]);
});

it("renumbers instead of reusing the id, even for 000-based ids", () => {
  const chapters: ChapterInfo[] = [
    { id: "000", startMs: 0, endMs: 1000 },
    { id: "001", startMs: 1000, endMs: 2000 },
    { id: "7", startMs: 2000, endMs: 3000 },
  ];
  expect(chaptersToVorbisComment(chapters).map((e) => e.key)).toEqual([
    "CHAPTER001",
    "CHAPTER002",
    "CHAPTER003",
  ]);
});

it("orders by startMs, keeping the input order of equal start times", () => {
  const chapters: ChapterInfo[] = [
    { id: "c", startMs: 5000, endMs: 6000, title: "C" },
    { id: "a", startMs: 0, endMs: 1000, title: "A" },
    { id: "b1", startMs: 1000, endMs: 1000, title: "B1" },
    { id: "b2", startMs: 1000, endMs: 5000, title: "B2" },
  ];
  expect(lines(chapters).filter((line) => line.includes("NAME"))).toEqual([
    "CHAPTER001NAME=A",
    "CHAPTER002NAME=B1",
    "CHAPTER003NAME=B2",
    "CHAPTER004NAME=C",
  ]);
});

it("writes only the leaves of a chapter tree", () => {
  const chapters: ChapterInfo[] = [
    {
      id: "part1",
      startMs: 0,
      endMs: 10_000,
      title: "Part 1",
      subChapters: [
        { id: "p1a", startMs: 0, endMs: 5000, title: "1-A" },
        { id: "p1b", startMs: 5000, endMs: 10_000, title: "1-B" },
      ],
    },
    { id: "part2", startMs: 10_000, endMs: 20_000, title: "Part 2" },
  ];
  expect(lines(chapters)).toEqual([
    "CHAPTER001=00:00:00.000",
    "CHAPTER001NAME=1-A",
    "CHAPTER002=00:00:05.000",
    "CHAPTER002NAME=1-B",
    "CHAPTER003=00:00:10.000",
    "CHAPTER003NAME=Part 2",
  ]);
});

it("does not write endMs or picture", () => {
  const chapters: ChapterInfo[] = [
    {
      id: "a",
      startMs: 1050,
      endMs: 9999,
      picture: { mimeType: "image/png", kind: 0, description: "", data: new Uint8Array([1]) },
    },
  ];
  expect(lines(chapters)).toEqual(["CHAPTER001=00:00:01.050"]);
});

it("stops after 999 chapters, keeping the earliest", () => {
  const chapters: ChapterInfo[] = Array.from({ length: 1200 }, (_unused, index) => {
    // Reverse the input so truncation must happen after sorting.
    const n = 1199 - index;
    return { id: `c${n}`, startMs: n * 1000, endMs: (n + 1) * 1000, title: `T${n}` };
  });
  const entries = chaptersToVorbisComment(chapters);
  expect(entries).toHaveLength(999 * 2);
  expect(entries[0]).toEqual({ key: "CHAPTER001", value: "00:00:00.000" });
  expect(entries.at(-2)).toEqual({ key: "CHAPTER999", value: "00:16:38.000" });
  expect(entries.at(-1)).toEqual({ key: "CHAPTER999NAME", value: "T998" });
  expect(entries.some((e) => e.key.startsWith("CHAPTER1000"))).toBe(false);
});

it("writes exactly 999 chapters without truncating", () => {
  const chapters: ChapterInfo[] = Array.from({ length: 999 }, (_unused, n) => ({
    id: `c${n}`,
    startMs: n,
    endMs: n + 1,
  }));
  expect(chaptersToVorbisComment(chapters)).toHaveLength(999);
});

it("does not mutate the input", () => {
  const chapters: ChapterInfo[] = [
    { id: "b", startMs: 1000, endMs: 2000 },
    { id: "a", startMs: 0, endMs: 1000 },
  ];
  const snapshot = structuredClone(chapters);
  chaptersToVorbisComment(chapters);
  expect(chapters).toEqual(snapshot);
});

it("round-trips startMs, title and url through vorbisCommentToChapters", () => {
  const chapters: ChapterInfo[] = [
    { id: "x", startMs: 0, endMs: 1050, title: "Intro", url: "https://example.com/intro" },
    { id: "y", startMs: 1050, endMs: 3_723_004, title: "日本語 = タイトル" },
    { id: "z", startMs: 3_723_004, endMs: 4_000_000 },
  ];
  const result = vorbisCommentToChapters({
    comments: chaptersToVorbisComment(chapters),
    durationMs: 4_000_000,
  });
  expect(result.warnings).toEqual([]);
  expect(result.chapters).toEqual([
    { id: "001", startMs: 0, endMs: 1050, title: "Intro", url: "https://example.com/intro" },
    { id: "002", startMs: 1050, endMs: 3_723_004, title: "日本語 = タイトル" },
    { id: "003", startMs: 3_723_004, endMs: 4_000_000 },
  ]);
});
