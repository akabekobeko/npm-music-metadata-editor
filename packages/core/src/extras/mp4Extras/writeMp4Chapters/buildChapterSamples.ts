import { Buffer } from "node:buffer";
import type { ChapterInfo } from "../../../types.js";
import { truncateUtf8 } from "../../../utils/encoding/truncateUtf8.js";

/** Largest title a text sample can hold: its length prefix is 16 bits. */
const MAX_TITLE_BYTES = 0xffff;

/**
 * The `encd` atom that follows every title: size 12, type `encd`, then
 * `0x00000100`, which marks the text as UTF-8. Same bytes as FFmpeg and
 * ATL.NET write.
 */
const ENCD: Uint8Array = Buffer.from("0000000c656e636400000100", "hex");

/**
 * Build the text samples of a QuickTime chapter track, one per chapter.
 *
 * Each sample is a u16 title length, the UTF-8 title and an `encd` atom. A
 * chapter without a title gets an empty one, since the sample still has to
 * exist to mark the chapter's time.
 *
 * @param chapters - Leaf chapters in `startMs` order.
 * @returns The sample bytes, in chapter order.
 */
export const buildChapterSamples = (chapters: readonly ChapterInfo[]): Uint8Array[] =>
  chapters.map(({ title }) => {
    const text = truncateUtf8(title ?? "", MAX_TITLE_BYTES);
    const length = Buffer.alloc(2);
    length.writeUInt16BE(text.length, 0);
    return new Uint8Array(Buffer.concat([length, text, ENCD]));
  });
