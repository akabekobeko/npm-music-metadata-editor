import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { buildChapterSamples } from "./buildChapterSamples.js";

const chapter = (title?: string) => ({
  id: "c",
  startMs: 0,
  endMs: 1,
  ...(title === undefined ? {} : { title }),
});

it("builds one sample per chapter: length, title, encd", () => {
  const [sample, ...rest] = buildChapterSamples([chapter("Hi")]);
  expect(rest).toEqual([]);
  expect(Buffer.from(sample as Uint8Array).toString("hex")).toBe(
    ["0002", "4869", "0000000c656e636400000100"].join(""),
  );
});

it("counts the title length in UTF-8 bytes", () => {
  const [sample] = buildChapterSamples([chapter("終章")]);
  expect(Buffer.from(sample as Uint8Array).readUInt16BE(0)).toBe(6);
  expect(sample).toHaveLength(2 + 6 + 12);
});

it("writes an empty title for a chapter without one", () => {
  const samples = buildChapterSamples([chapter(), chapter("")]);
  expect(samples.map((sample) => Buffer.from(sample).toString("hex"))).toEqual([
    "00000000000c656e636400000100",
    "00000000000c656e636400000100",
  ]);
});

it("cuts a title that does not fit the 16-bit length, at a character boundary", () => {
  const [sample] = buildChapterSamples([chapter("あ".repeat(21_846))]); // 65,538 bytes
  const view = Buffer.from(sample as Uint8Array);
  expect(view.readUInt16BE(0)).toBe(65_535);
  expect(view.toString("utf8", 2, 2 + 65_535)).toBe("あ".repeat(21_845));
});
