import { expect, it } from "vitest";
import type { Id3v2Frame } from "../../tags/id3v2/types.js";
import { NO_FRAME_FLAGS } from "../../tags/id3v2/writeId3v2/constants.js";
import { chapToChapter } from "../chapter/converters/chapToChapter.js";
import { chapterToChap } from "../chapter/converters/chapterToChap.js";
import { clearChapByteOffsets } from "./clearChapByteOffsets.js";

const CHAPTER = { id: "ch1", startMs: 1000, endMs: 2000, title: "Intro" };

/** A `CHAP` frame for {@link CHAPTER} whose byte offsets are 4096 and 8192. */
const chapWithOffsets = (): Id3v2Frame => {
  const frame = chapterToChap({ chapter: CHAPTER, majorVersion: 3 });
  const data = frame.data.slice();
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const offsets = CHAPTER.id.length + 1 + 8;
  view.setUint32(offsets, 4096);
  view.setUint32(offsets + 4, 8192);
  return { ...frame, data };
};

it("sets both byte offsets to 0xFFFFFFFF and keeps the rest of the frame", () => {
  const source = chapWithOffsets();
  const cleared = clearChapByteOffsets(source);
  expect(cleared.data).toEqual(chapterToChap({ chapter: CHAPTER, majorVersion: 3 }).data);
  expect(chapToChapter({ body: cleared.data, majorVersion: 3 })).toEqual(CHAPTER);
  expect(cleared.flags).toBe(source.flags);
});

it("does not modify the frame it was given", () => {
  const source = chapWithOffsets();
  const before = source.data.slice();
  clearChapByteOffsets(source);
  expect(source.data).toEqual(before);
});

it("returns the same frame when the offsets are already unused", () => {
  const frame = chapterToChap({ chapter: CHAPTER, majorVersion: 3 });
  expect(clearChapByteOffsets(frame)).toBe(frame);
});

it("returns frames other than CHAP, and CHAP frames too short for offsets, as they are", () => {
  const ctoc: Id3v2Frame = { id: "CTOC", flags: NO_FRAME_FLAGS, data: new Uint8Array(32) };
  expect(clearChapByteOffsets(ctoc)).toBe(ctoc);
  const noTerminator: Id3v2Frame = {
    id: "CHAP",
    flags: NO_FRAME_FLAGS,
    data: new Uint8Array(20).fill(0x41),
  };
  expect(clearChapByteOffsets(noTerminator)).toBe(noTerminator);
  const short: Id3v2Frame = {
    id: "CHAP",
    flags: NO_FRAME_FLAGS,
    data: Uint8Array.of(0x61, 0x00, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0),
  };
  expect(clearChapByteOffsets(short)).toBe(short);
});
