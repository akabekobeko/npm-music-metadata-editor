import { expect, it } from "vitest";
import type { VorbisCommentEntry } from "../../tags/vorbisComment/types.js";
import type { ChapterInfo } from "../../types.js";
import { matchesVorbisCommentChapters } from "./matchesVorbisCommentChapters.js";

/** Loosely written entries: mixed case and widths, out of time order, two unreadable numbers. */
const COMMENTS: readonly VorbisCommentEntry[] = [
  { key: "TITLE", value: "Loose" },
  { key: "chapter000", value: "00:10:00.000" },
  { key: "chapter000name", value: "Last by time" },
  { key: "chapter1", value: "05:00.5" },
  { key: "chapter1name", value: "Second" },
  { key: "chapter1url", value: "https://example.com/second" },
  { key: "CHAPTER02", value: "0:00:00,25" },
  { key: "CHAPTER02NAME", value: "First" },
  { key: "CHAPTER003NAME", value: "No start time" },
  { key: "CHAPTER004", value: "not a time" },
];

/** What {@link COMMENTS} reads as. */
const CHAPTERS: readonly ChapterInfo[] = [
  { id: "02", startMs: 250, endMs: 300_500, title: "First" },
  { id: "1", startMs: 300_500, endMs: 600_000, title: "Second", url: "https://example.com/second" },
  { id: "000", startMs: 600_000, endMs: 600_000, title: "Last by time" },
];

const matches = (chapters: readonly ChapterInfo[]): boolean =>
  matchesVorbisCommentChapters({ comments: COMMENTS, chapters });

it("matches the chapters the entries read as", () => {
  expect(matches(CHAPTERS)).toBe(true);
});

it("ignores id, endMs, input order and fractional milliseconds", () => {
  const [first, second, third] = CHAPTERS as [ChapterInfo, ChapterInfo, ChapterInfo];
  expect(
    matches([
      { ...third, id: "x", endMs: 700_000 },
      { ...first, startMs: 250.9 },
      { ...second, id: "y", endMs: 0 },
    ]),
  ).toBe(true);
});

it("treats a missing title or url as an empty one", () => {
  const comments = [{ key: "CHAPTER001", value: "00:00:00.000" }];
  const chapters = [{ id: "a", startMs: 0, endMs: 0, title: "", url: "" }];
  expect(matchesVorbisCommentChapters({ comments, chapters })).toBe(true);
});

it("compares the leaves of a chapter tree", () => {
  const [first, second, third] = CHAPTERS as [ChapterInfo, ChapterInfo, ChapterInfo];
  const parent = { id: "p", startMs: 250, endMs: 600_000, subChapters: [first, second] };
  expect(matches([parent, third])).toBe(true);
});

it("matches an empty list when no entry reads as a chapter", () => {
  expect(matchesVorbisCommentChapters({ comments: [], chapters: [] })).toBe(true);
  const unreadable = [
    { key: "CHAPTER003NAME", value: "No start time" },
    { key: "CHAPTER004", value: "not a time" },
  ];
  expect(matchesVorbisCommentChapters({ comments: unreadable, chapters: [] })).toBe(true);
});

it("does not match an empty list against chapters, nor chapters against none", () => {
  expect(matches([])).toBe(false);
  expect(matchesVorbisCommentChapters({ comments: [], chapters: CHAPTERS })).toBe(false);
});

it("does not match when a chapter is missing, added or changed", () => {
  const [first, second, third] = CHAPTERS as [ChapterInfo, ChapterInfo, ChapterInfo];
  expect(matches([first, second])).toBe(false);
  expect(matches([...CHAPTERS, { id: "x", startMs: 700_000, endMs: 700_000 }])).toBe(false);
  expect(matches([first, { ...second, title: "Other" }, third])).toBe(false);
  expect(matches([first, { ...second, url: undefined }, third])).toBe(false);
  expect(matches([first, second, { ...third, startMs: third.startMs + 1 }])).toBe(false);
});
