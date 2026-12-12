import { parseChapterTimecode } from "@akabeko/music-metadata-editor";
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
  expect(parseChaptersText(text)).toEqual({
    ok: true,
    entries: [
      { startMs: 0, title: "Intro" },
      { startMs: 15_000, title: "Creating a new production" },
      { startMs: 111_500, title: "Get a free account!" },
    ],
  });
});

it("accepts a line without a title", () => {
  expect(parseChaptersText("00:00:00\n00:01:00   \n")).toEqual({
    ok: true,
    entries: [
      { startMs: 0, title: "" },
      { startMs: 60_000, title: "" },
    ],
  });
});

it("keeps inner spacing of the title and trims its ends", () => {
  expect(parseChaptersText("  00:00:00 \t A  B: 12:34  ")).toEqual({
    ok: true,
    entries: [{ startMs: 0, title: "A  B: 12:34" }],
  });
});

it("skips blank lines and # comments", () => {
  const text = ["# chapters", "", "00:00:00 One", "   ", "  # indented", "00:00:10 Two"].join("\n");
  expect(parseChaptersText(text)).toEqual({
    ok: true,
    entries: [
      { startMs: 0, title: "One" },
      { startMs: 10_000, title: "Two" },
    ],
  });
});

it("removes a leading BOM and accepts CRLF line ends", () => {
  expect(parseChaptersText("﻿00:00:00 One\r\n00:00:10 Two\r\n")).toEqual({
    ok: true,
    entries: [
      { startMs: 0, title: "One" },
      { startMs: 10_000, title: "Two" },
    ],
  });
});

it("returns no entries for an empty document", () => {
  expect(parseChaptersText("")).toEqual({ ok: true, entries: [] });
  expect(parseChaptersText("\n# nothing\n")).toEqual({ ok: true, entries: [] });
});

it.each([
  ["a word", "Intro 00:00:00"],
  ["seconds only", "15 Intro"],
  ["a negative time", "-00:00:01 Intro"],
  ["three-digit seconds", "00:00:100 Intro"],
])("reports the number of a line starting with %s", (_label, line) => {
  const text = ["# header", "00:00:00 Ok", "", line, "nonsense too"].join("\n");
  expect(parseChaptersText(text)).toEqual({ ok: false, line: 4 });
});

it.each([
  "1:02:03",
  "01:02:03",
  "02:03",
  "2:03",
  "00:00:01.250",
  "00:01.5",
  "00:00:01,250",
  "00:00:01.5004",
  "100:00:00",
  "00:75:00",
  "15",
  "1:2:3:4",
  "aa:bb",
  "00:00:100",
  "99999999999999999:00:00",
])("reads the time %s as core's parseChapterTimecode does", (time) => {
  const expected = parseChapterTimecode(time);
  const parsed = parseChaptersText(`${time} Title`);
  expect(parsed).toEqual(
    expected === undefined
      ? { ok: false, line: 1 }
      : { ok: true, entries: [{ startMs: expected, title: "Title" }] },
  );
});

it("reads back what formatChaptersText wrote", () => {
  const entries = [
    { startMs: 0, title: "Intro" },
    { startMs: 15_000, title: "" },
    { startMs: 111_500, title: "# not a comment: 1:23" },
    { startMs: 400_000_000, title: "Past 100 hours" },
  ];
  expect(parseChaptersText(formatChaptersText(entries))).toEqual({ ok: true, entries });
});
