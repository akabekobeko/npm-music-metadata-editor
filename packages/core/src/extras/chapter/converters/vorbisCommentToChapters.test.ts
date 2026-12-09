import { expect, it } from "vitest";
import type { VorbisCommentEntry } from "../../../tags/vorbisComment/types.js";
import {
  BAD_CHAPTER_TIME_WARNING_CODE,
  vorbisCommentToChapters,
} from "./vorbisCommentToChapters.js";

/** Build entries from `[key, value]` pairs. */
const entries = (...pairs: [string, string][]): VorbisCommentEntry[] =>
  pairs.map(([key, value]) => ({ key, value }));

it("returns nothing for a comment block without chapter keys", () => {
  expect(vorbisCommentToChapters({ comments: [] })).toEqual({ chapters: [], warnings: [] });
  const comments = entries(["TITLE", "x"], ["ARTIST", "y"]);
  expect(vorbisCommentToChapters({ comments })).toEqual({ chapters: [], warnings: [] });
});

it("reads 001-based chapters with NAME and URL", () => {
  const comments = entries(
    ["TITLE", "x"],
    ["CHAPTER001", "00:00:00.000"],
    ["CHAPTER001NAME", "Intro"],
    ["CHAPTER001URL", "https://example.com/intro"],
    ["CHAPTER002", "00:00:15.000"],
    ["CHAPTER002NAME", "Body"],
  );
  expect(vorbisCommentToChapters({ comments, durationMs: 60_000 })).toEqual({
    chapters: [
      { id: "001", startMs: 0, endMs: 15_000, title: "Intro", url: "https://example.com/intro" },
      { id: "002", startMs: 15_000, endMs: 60_000, title: "Body" },
    ],
    warnings: [],
  });
});

it("reads 000-based chapters", () => {
  const comments = entries(
    ["CHAPTER000", "00:00:00.000"],
    ["CHAPTER000NAME", "A"],
    ["CHAPTER001", "00:00:10.000"],
    ["CHAPTER001NAME", "B"],
  );
  const { chapters } = vorbisCommentToChapters({ comments });
  expect(chapters.map((c) => [c.id, c.startMs, c.title])).toEqual([
    ["000", 0, "A"],
    ["001", 10_000, "B"],
  ]);
});

it("treats numbers of different widths as the same chapter", () => {
  const comments = entries(
    ["CHAPTER1", "00:00:05.000"],
    ["CHAPTER001NAME", "One"],
    ["CHAPTER01URL", "https://example.com/1"],
  );
  expect(vorbisCommentToChapters({ comments }).chapters).toEqual([
    { id: "1", startMs: 5000, endMs: 5000, title: "One", url: "https://example.com/1" },
  ]);
});

it("takes the id from the start-time key as written", () => {
  const comments = entries(
    ["CHAPTER01NAME", "One"],
    ["CHAPTER001", "00:00:05.000"],
    ["CHAPTER2", "00:00:06.000"],
  );
  expect(vorbisCommentToChapters({ comments }).chapters.map((c) => c.id)).toEqual(["001", "2"]);
});

it("matches keys case-insensitively", () => {
  const comments = entries(
    ["chapter001", "00:00:01.000"],
    ["chapter001name", "lower"],
    ["Chapter001Url", "https://example.com/"],
  );
  expect(vorbisCommentToChapters({ comments }).chapters).toEqual([
    { id: "001", startMs: 1000, endMs: 1000, title: "lower", url: "https://example.com/" },
  ]);
});

it("keeps the first value of a repeated key", () => {
  const comments = entries(
    ["CHAPTER001", "00:00:01.000"],
    ["CHAPTER001", "00:00:09.000"],
    ["CHAPTER001NAME", "first"],
    ["chapter1name", "second"],
    ["CHAPTER001URL", "https://example.com/first"],
    ["CHAPTER001URL", "https://example.com/second"],
  );
  expect(vorbisCommentToChapters({ comments }).chapters).toEqual([
    { id: "001", startMs: 1000, endMs: 1000, title: "first", url: "https://example.com/first" },
  ]);
});

it("tolerates gaps in the numbering", () => {
  const comments = entries(
    ["CHAPTER001", "00:00:00.000"],
    ["CHAPTER005", "00:00:10.000"],
    ["CHAPTER999", "00:00:20.000"],
  );
  const { chapters } = vorbisCommentToChapters({ comments });
  expect(chapters.map((c) => [c.id, c.startMs, c.endMs])).toEqual([
    ["001", 0, 10_000],
    ["005", 10_000, 20_000],
    ["999", 20_000, 20_000],
  ]);
});

it("orders by start time when it disagrees with the numbering", () => {
  const comments = entries(
    ["CHAPTER001", "00:10:00.000"],
    ["CHAPTER002", "00:00:00.000"],
    ["CHAPTER003", "00:05:00.000"],
  );
  const { chapters } = vorbisCommentToChapters({ comments, durationMs: 900_000 });
  expect(chapters.map((c) => [c.id, c.startMs, c.endMs])).toEqual([
    ["002", 0, 300_000],
    ["003", 300_000, 600_000],
    ["001", 600_000, 900_000],
  ]);
});

it("orders chapters sharing a start time by number, not by file order", () => {
  const comments = entries(
    ["CHAPTER003", "00:00:05.000"],
    ["CHAPTER001", "00:00:05.000"],
    ["CHAPTER002", "00:00:05.000"],
  );
  const ids = vorbisCommentToChapters({ comments }).chapters.map((c) => c.id);
  expect(ids).toEqual(["001", "002", "003"]);
});

it("drops a number that has a NAME but no start time, without a warning", () => {
  const comments = entries(
    ["CHAPTER001", "00:00:00.000"],
    ["CHAPTER002NAME", "orphan"],
    ["CHAPTER002URL", "https://example.com/orphan"],
  );
  const result = vorbisCommentToChapters({ comments });
  expect(result.chapters.map((c) => c.id)).toEqual(["001"]);
  expect(result.warnings).toEqual([]);
});

it("drops a number whose start time cannot be parsed and warns", () => {
  const comments = entries(
    ["CHAPTER001", "00:00:00.000"],
    ["CHAPTER002", "soon"],
    ["CHAPTER002NAME", "Broken"],
    ["CHAPTER003", "00:00:30.000"],
  );
  const result = vorbisCommentToChapters({ comments });
  expect(result.chapters.map((c) => [c.id, c.endMs])).toEqual([
    ["001", 30_000],
    ["003", 30_000],
  ]);
  expect(result.warnings).toEqual([
    {
      severity: "warn",
      code: BAD_CHAPTER_TIME_WARNING_CODE,
      message: 'CHAPTER002: skipped, cannot parse start time "soon"',
    },
  ]);
});

it("does not fall back to a later value when the first start time is unparseable", () => {
  const comments = entries(["CHAPTER001", "??"], ["CHAPTER001", "00:00:01.000"]);
  const result = vorbisCommentToChapters({ comments });
  expect(result.chapters).toEqual([]);
  expect(result.warnings).toHaveLength(1);
});

it("quotes only the head of a long unparseable value", () => {
  const comments = entries(["CHAPTER001", `${"x".repeat(5000)}\n`]);
  const [warning] = vorbisCommentToChapters({ comments }).warnings;
  expect(warning?.message.length).toBeLessThan(100);
  expect(warning?.message).not.toContain("\n");
});

it.each(["CHAPTERS", "CHAPTER", "CHAPTER001FOO", "CHAPTER0001", "CHAPTER0001NAME", "CHAPTER 001"])(
  "ignores the non-chapter key %s",
  (key) => {
    const comments = entries([key, "00:00:01.000"]);
    expect(vorbisCommentToChapters({ comments })).toEqual({ chapters: [], warnings: [] });
  },
);

it("omits an empty NAME or URL", () => {
  const comments = entries(
    ["CHAPTER001", "00:00:00.000"],
    ["CHAPTER001NAME", ""],
    ["CHAPTER001URL", ""],
  );
  expect(vorbisCommentToChapters({ comments }).chapters).toEqual([
    { id: "001", startMs: 0, endMs: 0 },
  ]);
});

it.each([
  { duration: "unknown", durationMs: undefined, expectedEnd: 20_000 },
  { duration: "equal to the last start", durationMs: 20_000, expectedEnd: 20_000 },
  { duration: "before the last start", durationMs: 5000, expectedEnd: 20_000 },
  { duration: "after the last start", durationMs: 20_001, expectedEnd: 20_001 },
])("closes the last chapter when the duration is $duration", ({ durationMs, expectedEnd }) => {
  const comments = entries(["CHAPTER001", "00:00:00.000"], ["CHAPTER002", "00:00:20.000"]);
  const { chapters } = vorbisCommentToChapters({ comments, durationMs });
  expect(chapters.map((c) => c.endMs)).toEqual([20_000, expectedEnd]);
});

it("reads all 1,000 possible numbers", () => {
  const comments = Array.from({ length: 1000 }, (_unused, n) => ({
    key: `CHAPTER${String(n).padStart(3, "0")}`,
    value: `00:00:${String(n % 60).padStart(2, "0")}.000`,
  }));
  expect(vorbisCommentToChapters({ comments }).chapters).toHaveLength(1000);
});
