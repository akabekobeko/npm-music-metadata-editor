import { PictureKind } from "@akabeko/music-metadata-editor";
import { expect, it } from "vitest";
import { formatChaptersText } from "./formatChaptersText.js";

it("writes HH:MM:SS.mmm and the title, one chapter per line", () => {
  expect(
    formatChaptersText([
      { id: "chp1", startMs: 0, endMs: 15_000, title: "Intro" },
      { id: "chp2", startMs: 15_000, endMs: 111_500, title: "Creating a new production" },
      { id: "chp3", startMs: 111_500, endMs: 3_723_004, title: "Get a free account!" },
      { id: "chp4", startMs: 3_723_004, endMs: 4_000_000, title: "Outro" },
    ]),
  ).toBe(
    [
      "00:00:00.000 Intro",
      "00:00:15.000 Creating a new production",
      "00:01:51.500 Get a free account!",
      "01:02:03.004 Outro",
      "",
    ].join("\n"),
  );
});

it("returns an empty string for an empty list", () => {
  expect(formatChaptersText([])).toBe("");
});

it("writes only the time for a chapter without a title", () => {
  expect(
    formatChaptersText([
      { id: "chp1", startMs: 0, endMs: 1000 },
      { id: "chp2", startMs: 1000, endMs: 2000, title: "" },
    ]),
  ).toBe("00:00:00.000\n00:00:01.000\n");
});

it("leaves out url, picture and the end time", () => {
  expect(
    formatChaptersText([
      {
        id: "chp1",
        startMs: 0,
        endMs: 1000,
        title: "Intro",
        url: "https://example.com/",
        picture: { kind: PictureKind.Other, mimeType: "image/png", data: new Uint8Array([1]) },
      },
    ]),
  ).toBe("00:00:00.000 Intro\n");
});

it("flattens nested chapters to their leaves", () => {
  expect(
    formatChaptersText([
      {
        id: "part1",
        startMs: 0,
        endMs: 2000,
        title: "Part 1",
        subChapters: [
          { id: "a", startMs: 0, endMs: 1000, title: "A" },
          { id: "b", startMs: 1000, endMs: 2000, title: "B" },
        ],
      },
      { id: "c", startMs: 2000, endMs: 3000, title: "C", subChapters: [] },
    ]),
  ).toBe("00:00:00.000 A\n00:00:01.000 B\n00:00:02.000 C\n");
});

it("keeps a title with line breaks on one line", () => {
  expect(
    formatChaptersText([{ id: "chp1", startMs: 0, endMs: 1000, title: " One \r\n Two\nThree " }]),
  ).toBe("00:00:00.000 One Two Three\n");
});
