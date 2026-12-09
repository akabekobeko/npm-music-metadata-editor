import { Buffer } from "node:buffer";
import { BOX_HEADER_SIZE, LARGE_BOX_HEADER_SIZE } from "../constants.js";
import type { Atom } from "./types.js";

/** Arguments for {@link listBoxes}. */
type Args = {
  /** Buffer holding the boxes. */
  readonly source: Uint8Array;
  /** Offset of the first box header. */
  readonly start: number;
  /** End of the enclosing payload. */
  readonly end: number;
};

/** Result of {@link listBoxes}. */
type Result = {
  /** The sibling boxes, in file order, without `children`. */
  readonly boxes: Atom[];
  /** Where the walk stopped: `end`, or the start of the bytes it could not read as a box. */
  readonly stoppedAt: number;
};

/**
 * List the sibling boxes of a payload that `parseAtomTree` leaves unparsed
 * (such as `tref`), without failing on malformed input.
 *
 * The three size forms of `parseAtomTree` are followed: a 32-bit size, `1`
 * for a 64-bit `largesize` after the type, and `0` for a box that runs to
 * `end`. A box shorter than its header or running past `end` stops the walk;
 * the bytes from there on are reported through `stoppedAt`.
 *
 * @returns The boxes read and where the walk stopped. Never throws.
 */
export const listBoxes = ({ source, start, end }: Args): Result => {
  const view = Buffer.from(source.buffer, source.byteOffset, source.byteLength);
  const boxes: Atom[] = [];
  let pos = start;
  while (pos + BOX_HEADER_SIZE <= end) {
    const sizes = readSizes({ view, pos, end });
    if (sizes === undefined) {
      break;
    }

    boxes.push({
      type: view.toString("latin1", pos + 4, pos + 8),
      offset: pos,
      size: sizes.size,
      headerSize: sizes.headerSize,
      payloadOffset: pos + sizes.headerSize,
      payloadSize: sizes.size - sizes.headerSize,
    });
    pos += sizes.size;
  }

  return { boxes, stoppedAt: pos };
};

/** Arguments for {@link readSizes}. */
type ReadSizesArgs = {
  /** Buffer view over the whole source. */
  view: Buffer;
  /** Offset of the box header; at least 8 bytes lie before `end`. */
  pos: number;
  /** End of the enclosing payload. */
  end: number;
};

/**
 * Read the size of a box and of its header.
 *
 * @returns The sizes, or `undefined` when the box is shorter than its header
 *   or runs past `end`.
 */
const readSizes = ({
  view,
  pos,
  end,
}: ReadSizesArgs): { size: number; headerSize: number } | undefined => {
  const declared = view.readUInt32BE(pos);
  if (declared === 0) {
    return { size: end - pos, headerSize: BOX_HEADER_SIZE };
  }

  if (declared !== 1) {
    return declared < BOX_HEADER_SIZE || declared > end - pos
      ? undefined
      : { size: declared, headerSize: BOX_HEADER_SIZE };
  }

  if (pos + LARGE_BOX_HEADER_SIZE > end) {
    return undefined;
  }

  // Compared in bigint: a 64-bit size may not fit a number, `end - pos` does.
  const large = view.readBigUInt64BE(pos + BOX_HEADER_SIZE);
  return large < BigInt(LARGE_BOX_HEADER_SIZE) || large > BigInt(end - pos)
    ? undefined
    : { size: Number(large), headerSize: LARGE_BOX_HEADER_SIZE };
};
