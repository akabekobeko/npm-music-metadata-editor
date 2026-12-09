import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import { buildAtom } from "../../../formats/mp4/writeMp4/buildAtom.js";
import type { ChapterInfo } from "../../../types.js";
import { readNeroChapters } from "../readNeroChapters.js";
import { buildNeroChapters } from "./buildNeroChapters.js";

const chapter = (startMs: number, title?: string): ChapterInfo => ({
  id: `c${startMs}`,
  startMs,
  endMs: startMs + 1,
  ...(title === undefined ? {} : { title }),
});

/** Read a `chpl` atom back through the reader, wrapped as `moov.udta.chpl`. */
const readBack = (chpl: Uint8Array) => {
  const source = buildAtom("moov", buildAtom("udta", chpl));
  return readNeroChapters(source, parseAtomTree(source));
};

it("returns nothing when there is no chapter", () => {
  expect(buildNeroChapters([])).toBeUndefined();
});

it("writes version 1 with four zero bytes before the one-byte count", () => {
  const chpl = Buffer.from(buildNeroChapters([chapter(1_500, "Hi")]) as Uint8Array);
  expect(chpl.toString("hex")).toBe(
    [
      "0000001c", // size
      "6368706c", // "chpl"
      "01000000", // version 1, flags 0
      "00000000", // unknown
      "01", // count
      "0000000000e4e1c0", // 1500 ms in 100 ns units
      "02",
      "4869", // "Hi"
    ].join(""),
  );
});

it("round-trips start times and UTF-8 titles through the reader", () => {
  const chpl = buildNeroChapters([
    chapter(0, "Intro"),
    chapter(111_500, "終章 Outro"),
  ]) as Uint8Array;
  expect(readBack(chpl)).toEqual({
    found: true,
    chapters: [
      { startMs: 0, title: "Intro" },
      { startMs: 111_500, title: "終章 Outro" },
    ],
    warnings: [],
  });
});

it("writes an empty title for a chapter without one", () => {
  expect(readBack(buildNeroChapters([chapter(0)]) as Uint8Array).chapters).toEqual([
    { startMs: 0, title: "" },
  ]);
});

it("writes only the first 255 chapters", () => {
  const many = Array.from({ length: 256 }, (_, index) => chapter(index * 10, `${index}`));
  const { chapters, warnings } = readBack(buildNeroChapters(many) as Uint8Array);
  expect(chapters).toHaveLength(255);
  expect(chapters[254]).toEqual({ startMs: 2_540, title: "254" });
  expect(warnings).toEqual([]);
});

it("cuts a title to 255 bytes without splitting a character", () => {
  const { chapters } = readBack(
    buildNeroChapters([chapter(0, `a${"あ".repeat(90)}`)]) as Uint8Array,
  );
  // 1 + 84 × 3 = 253 bytes; the next character would reach 256.
  expect(chapters[0]?.title).toBe(`a${"あ".repeat(84)}`);
});

it("rounds a fractional start time to the nearest millisecond", () => {
  expect(readBack(buildNeroChapters([chapter(10.6, "x")]) as Uint8Array).chapters[0]?.startMs).toBe(
    11,
  );
});
