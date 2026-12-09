import { Buffer } from "node:buffer";
import { listBoxes } from "../../../formats/mp4/atom/listBoxes.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { sliceAtom } from "../../../formats/mp4/writeMp4/sliceAtom.js";
import { CHAPTER_TIMESCALE } from "./constants.js";

/** Arguments for {@link rescaleEdts}. */
type Args = {
  /** Whole-file bytes (where atom offsets point). */
  readonly source: Uint8Array;
  /** The `edts` atom of the chapter track being replaced. */
  readonly edts: Atom;
  /** Ticks per second of that track's media (`mdhd`), when readable. */
  readonly fromTimescale: number | undefined;
};

/**
 * Copy an `edts` atom for use in the new chapter track, whose media runs at
 * {@link CHAPTER_TIMESCALE} ticks per second.
 *
 * Each `elst` entry holds a `segment_duration` in movie ticks, which stays
 * as it is, and a `media_time` in ticks of the track's own media. The latter
 * would mean a different point in time under the new timescale, so it is
 * converted; -1 (an empty edit) is kept.
 *
 * @returns The `edts` bytes to write, or `undefined` when the edit list
 *   cannot be converted (unknown timescale or version, cut short), in which
 *   case the new track gets none.
 */
export const rescaleEdts = ({ source, edts, fromTimescale }: Args): Uint8Array | undefined => {
  if (fromTimescale === CHAPTER_TIMESCALE) {
    return sliceAtom(source, edts);
  }

  if (fromTimescale === undefined || fromTimescale <= 0) {
    return undefined;
  }

  const copy = Buffer.from(sliceAtom(source, edts));
  const { boxes, stoppedAt } = listBoxes({
    source,
    start: edts.payloadOffset,
    end: edts.payloadOffset + edts.payloadSize,
  });
  if (stoppedAt !== edts.payloadOffset + edts.payloadSize) {
    return undefined;
  }

  for (const elst of boxes.filter((box) => box.type === "elst")) {
    // Position of the `elst` payload inside the copy.
    const base = elst.payloadOffset - edts.offset;
    if (elst.payloadSize < 8) {
      return undefined;
    }

    const version = copy.readUInt8(base);
    const count = copy.readUInt32BE(base + 4);
    const entrySize = version === 0 ? 12 : 20;
    if (version > 1 || count * entrySize > elst.payloadSize - 8) {
      return undefined;
    }

    for (let index = 0; index < count; index += 1) {
      const entry = base + 8 + index * entrySize;
      if (version === 0) {
        const mediaTime = copy.readInt32BE(entry + 4);
        if (mediaTime >= 0) {
          copy.writeInt32BE(convert(mediaTime, fromTimescale), entry + 4);
        }
      } else {
        const mediaTime = copy.readBigInt64BE(entry + 8);
        if (mediaTime >= 0n) {
          copy.writeBigInt64BE(BigInt(convert(Number(mediaTime), fromTimescale)), entry + 8);
        }
      }
    }
  }

  return new Uint8Array(copy.buffer, copy.byteOffset, copy.byteLength);
};

/**
 * Convert a time from one media timescale to {@link CHAPTER_TIMESCALE}.
 *
 * @param ticks - Time in ticks of `fromTimescale`.
 * @param fromTimescale - Ticks per second of the old media.
 * @returns The same time in the new ticks, rounded, and kept within 31 bits.
 */
const convert = (ticks: number, fromTimescale: number): number =>
  Math.min(Math.round((ticks * CHAPTER_TIMESCALE) / fromTimescale), 0x7fff_ffff);
