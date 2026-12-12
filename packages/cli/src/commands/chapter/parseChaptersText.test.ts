import { CommanderError } from "commander";
import { expect, it } from "vitest";
import { formatChaptersText } from "./formatChaptersText.js";
import { parseChaptersText } from "./parseChaptersText.js";

it("parses one chapter per line", () => {
  const text = [
    "00:00:00.000 Intro",
    "00:00:15.000 Creating a new production",
    "00:01:51.500 Get a free account!",
    "",
  ].join("\n");
  expect(parseChaptersText(text)).toEqual([
    { startMs: 0, title: "Intro" },
    { startMs: 15_000, title: "Creating a new production" },
    { startMs: 111_500, title: "Get a free account!" },
  ]);
});

it.each([
  { notation: "H:MM:SS", time: "1:02:03", startMs: 3_723_000 },
  { notation: "HH:MM:SS", time: "01:02:03", startMs: 3_723_000 },
  { notation: "MM:SS", time: "02:03", startMs: 123_000 },
  { notation: "M:SS", time: "2:03", startMs: 123_000 },
  { notation: "a millisecond fraction", time: "00:00:01.250", startMs: 1_250 },
  { notation: "a short fraction", time: "00:01.5", startMs: 1_500 },
  { notation: "a comma fraction", time: "00:00:01,250", startMs: 1_250 },
  { notation: "hours past two digits", time: "100:00:00", startMs: 360_000_000 },
])("reads a time written as $notation", ({ time, startMs }) => {
  expect(parseChaptersText(`${time} Title`)).toEqual([{ startMs, title: "Title" }]);
});

it("accepts a line without a title", () => {
  expect(parseChaptersText("00:00:00\n00:01:00   \n")).toEqual([
    { startMs: 0 },
    { startMs: 60_000 },
  ]);
});

it("keeps inner spacing of the title and trims its ends", () => {
  expect(parseChaptersText("  00:00:00 \t A  B: 12:34  ")).toEqual([
    { startMs: 0, title: "A  B: 12:34" },
  ]);
});

it("skips blank lines and # comments", () => {
  const text = [
    "# chapters",
    "",
    "00:00:00 One",
    "   ",
    "  # indented comment",
    "00:00:10 Two",
  ].join("\n");
  expect(parseChaptersText(text)).toEqual([
    { startMs: 0, title: "One" },
    { startMs: 10_000, title: "Two" },
  ]);
});

it("removes a leading BOM and accepts CRLF line ends", () => {
  expect(parseChaptersText("﻿00:00:00 One\r\n00:00:10 Two\r\n")).toEqual([
    { startMs: 0, title: "One" },
    { startMs: 10_000, title: "Two" },
  ]);
});

it("returns an empty list for an empty document", () => {
  expect(parseChaptersText("")).toEqual([]);
  expect(parseChaptersText("\n# nothing\n")).toEqual([]);
});

it.each([
  ["a word", "Intro 00:00:00"],
  ["seconds only", "15 Intro"],
  ["a negative time", "-00:00:01 Intro"],
  ["three-digit seconds", "00:00:100 Intro"],
])("rejects a line starting with %s, naming the line", (_label, line) => {
  const text = ["# header", "00:00:00 Ok", "", line].join("\n");
  expect(() => parseChaptersText(text)).toThrow(/^--text: line 4: /);
});

it("throws a usage error (exit code 2)", () => {
  try {
    parseChaptersText("nope");
    expect.unreachable();
  } catch (error) {
    expect(error).toBeInstanceOf(CommanderError);
    expect((error as CommanderError).exitCode).toBe(2);
  }
});

it("rejects two lines with the same time", () => {
  expect(() => parseChaptersText("00:00:00 A\n0:00 B\n")).toThrow('duplicate "startMs" value 0');
});

it("reads back what formatChaptersText wrote", () => {
  const chapters = [
    { id: "chp1", startMs: 0, endMs: 15_000, title: "Intro" },
    { id: "chp2", startMs: 15_000, endMs: 111_500 },
    { id: "chp3", startMs: 111_500, endMs: 400_000_000, title: "# not a comment: 1:23" },
    { id: "chp4", startMs: 400_000_000, endMs: 400_000_001, title: "Past 100 hours" },
  ];
  expect(parseChaptersText(formatChaptersText(chapters))).toEqual(
    chapters.map(({ startMs, title }) => (title === undefined ? { startMs } : { startMs, title })),
  );
});
