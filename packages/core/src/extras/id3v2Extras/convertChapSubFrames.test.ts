import { expect, it } from "vitest";
import type { Id3v2Frame } from "../../tags/id3v2/types.js";
import { NO_FRAME_FLAGS } from "../../tags/id3v2/writeId3v2/constants.js";
import { encodeSyncSafeInt32 } from "../../utils/syncSafeInt/encodeSyncSafeInt32.js";
import { buildCtoc } from "../chapter/converters/buildCtoc.js";
import { chapToChapter } from "../chapter/converters/chapToChapter.js";
import { chapterToChap } from "../chapter/converters/chapterToChap.js";
import { decodeCtoc } from "../chapter/converters/ctocToHierarchy.js";
import { convertChapSubFrames } from "./convertChapSubFrames.js";

/** A chapter whose title is a sub-frame of 128 bytes or more. */
const CHAPTER = {
  id: "ch1",
  startMs: 1000,
  endMs: 2000,
  title: "t".repeat(300),
  url: "https://example.com/",
};

const ctoc = (majorVersion: 3 | 4): Id3v2Frame =>
  buildCtoc({
    id: "toc",
    childElementIds: ["ch1", "ch2"],
    isTopLevel: true,
    ordered: true,
    description: "d".repeat(200),
    majorVersion,
  });

it.each([
  [4, 3],
  [3, 4],
] as const)("re-encodes the sub-frames of a v2.%i CHAP for v2.%i", (from, to) => {
  const frame = chapterToChap({ chapter: CHAPTER, majorVersion: from });
  const converted = convertChapSubFrames({ frame, from, to });
  expect(converted.data).toEqual(chapterToChap({ chapter: CHAPTER, majorVersion: to }).data);
  expect(chapToChapter({ body: converted.data, majorVersion: to })).toEqual(CHAPTER);
});

it.each([
  [4, 3],
  [3, 4],
] as const)("re-encodes the sub-frames of a v2.%i CTOC for v2.%i", (from, to) => {
  const converted = convertChapSubFrames({ frame: ctoc(from), from, to });
  expect(converted.data).toEqual(ctoc(to).data);
  expect(decodeCtoc({ body: converted.data, majorVersion: to })?.description).toBe("d".repeat(200));
});

it("does not modify the frame it was given", () => {
  const frame = chapterToChap({ chapter: CHAPTER, majorVersion: 4 });
  const before = frame.data.slice();
  convertChapSubFrames({ frame, from: 4, to: 3 });
  expect(frame.data).toEqual(before);
});

it("returns the same frame when the version does not change or the tag is v2.2", () => {
  const frame = chapterToChap({ chapter: CHAPTER, majorVersion: 3 });
  expect(convertChapSubFrames({ frame, from: 3, to: 3 })).toBe(frame);
  expect(convertChapSubFrames({ frame, from: 2, to: 3 })).toBe(frame);
});

it("returns the same frame for other frame IDs and for bodies without sub-frames", () => {
  const other: Id3v2Frame = { id: "PRIV", flags: NO_FRAME_FLAGS, data: new Uint8Array(200) };
  expect(convertChapSubFrames({ frame: other, from: 4, to: 3 })).toBe(other);

  const truncated: Id3v2Frame = {
    id: "CHAP",
    flags: NO_FRAME_FLAGS,
    data: new Uint8Array([0x63, 0x68, 0x31, 0x00, 0x00, 0x00]),
  };
  expect(convertChapSubFrames({ frame: truncated, from: 4, to: 3 })).toBe(truncated);

  const unterminated: Id3v2Frame = {
    id: "CTOC",
    flags: NO_FRAME_FLAGS,
    data: new Uint8Array([0x74, 0x6f, 0x63, 0x00, 0x03, 0x02, 0x63, 0x68, 0x31, 0x00, 0x63]),
  };
  expect(convertChapSubFrames({ frame: unterminated, from: 4, to: 3 })).toBe(unterminated);
});

it("keeps the bytes after the last sub-frame that parses", () => {
  const frame = chapterToChap({ chapter: CHAPTER, majorVersion: 4 });
  // Padding, then bytes no parser reaches.
  const tail = new Uint8Array([0x00, 0x00, 0xde, 0xad]);
  const data = new Uint8Array(frame.data.length + tail.length);
  data.set(frame.data, 0);
  data.set(tail, frame.data.length);

  const converted = convertChapSubFrames({ frame: { ...frame, data }, from: 4, to: 3 });
  const expected = chapterToChap({ chapter: CHAPTER, majorVersion: 3 }).data;
  expect(converted.data.subarray(0, expected.length)).toEqual(expected);
  expect(converted.data.subarray(expected.length)).toEqual(tail);
});

it("drops the data length indicator of a v2.4 sub-frame", () => {
  const plain = chapterToChap({ chapter: { id: "ch1", startMs: 0, endMs: 1 }, majorVersion: 4 });
  const text = new Uint8Array([0x03, ...new TextEncoder().encode("x".repeat(150))]);
  const header = new Uint8Array(10);
  header.set(new TextEncoder().encode("TIT2"), 0);
  header.set(encodeSyncSafeInt32(text.length + 4), 4);
  header[9] = 0x01;
  const data = new Uint8Array([
    ...plain.data,
    ...header,
    ...encodeSyncSafeInt32(text.length),
    ...text,
  ]);

  const converted = convertChapSubFrames({ frame: { ...plain, data }, from: 4, to: 3 });
  expect(chapToChapter({ body: converted.data, majorVersion: 3 })?.title).toBe("x".repeat(150));
});

it("keeps a v2.4 sub-frame whose size is not synchsafe, and everything after it", () => {
  const short = { id: "ch1", startMs: 0, endMs: 1, url: "https://example.com/" };
  const withUrl = chapterToChap({ chapter: short, majorVersion: 4 });
  // A title of 200 characters written with a plain integer size (201 = 0xC9).
  const withTitle = chapterToChap({
    chapter: { id: "ch1", startMs: 0, endMs: 1, title: "t".repeat(200) },
    majorVersion: 3,
  });
  const tail = withTitle.data.subarray(short.id.length + 1 + 16);
  const data = new Uint8Array([...withUrl.data, ...tail]);

  const converted = convertChapSubFrames({ frame: { ...withUrl, data }, from: 4, to: 3 });
  expect(converted.data).toEqual(data);
  expect(chapToChapter({ body: converted.data, majorVersion: 3 })).toEqual({
    ...short,
    title: "t".repeat(200),
  });
});
