import { Buffer } from "node:buffer";
import { buildAtom } from "../../../formats/mp4/writeMp4/buildAtom.js";
import type { ChapterInfo } from "../../../types.js";
import { truncateUtf8 } from "../../../utils/encoding/truncateUtf8.js";
import { MAX_NERO_CHAPTERS, MAX_NERO_TITLE_BYTES } from "../../chapter/constants.js";

/** Nero start times count 100 ns units; this many make one millisecond. */
const UNITS_PER_MS = 10_000n;

/**
 * Build the Nero chapter atom (`chpl`) for `moov.udta`.
 *
 * Layout (big endian), the one FFmpeg and ATL.NET write:
 * - version 1, flags 0, four unknown bytes (0)
 * - u8 chapter count
 * - per chapter: u64 start time (100 ns units), u8 title length, UTF-8 title
 *
 * The count and the title length are one byte each, so only the first
 * {@link MAX_NERO_CHAPTERS} chapters are written and a title is cut to
 * {@link MAX_NERO_TITLE_BYTES} bytes at a character boundary. End times are
 * not stored by this format.
 *
 * @param chapters - Leaf chapters in `startMs` order.
 * @returns The `chpl` atom, or `undefined` when there is no chapter to write.
 */
export const buildNeroChapters = (chapters: readonly ChapterInfo[]): Uint8Array | undefined => {
  if (chapters.length === 0) {
    return undefined;
  }

  const written = chapters.slice(0, MAX_NERO_CHAPTERS);
  const entries = written.map(({ startMs, title }) => {
    const text = truncateUtf8(title ?? "", MAX_NERO_TITLE_BYTES);
    const head = Buffer.alloc(9);
    head.writeBigUInt64BE(BigInt(Math.round(startMs)) * UNITS_PER_MS, 0);
    head.writeUInt8(text.length, 8);
    return Buffer.concat([head, text]);
  });
  const head = Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, written.length]);
  return buildAtom("chpl", Buffer.concat([head, ...entries]));
};
