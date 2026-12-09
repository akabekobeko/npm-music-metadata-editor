import { Buffer } from "node:buffer";
import { findAtom } from "../../../formats/mp4/atom/findAtom.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";

/** What the chapter writer takes from `mvhd`. */
export type MovieHeader = {
  /** Ticks per second of the movie. */
  readonly timescale: number;
  /** Creation time in seconds since 1904; 0 when it does not fit 32 bits. */
  readonly creationTime: number;
  /** Modification time in seconds since 1904; 0 when it does not fit 32 bits. */
  readonly modificationTime: number;
  /** `next_track_ID` and where it sits in the file, when `mvhd` is long enough to hold it. */
  readonly nextTrackId?: { readonly value: number; readonly offset: number };
};

/** Used when `mvhd` is missing or too short to read. */
const FALLBACK: MovieHeader = { timescale: 1000, creationTime: 0, modificationTime: 0 };

/** Payload offsets by `mvhd` version: 32-bit times in version 0, 64-bit in version 1. */
const LAYOUTS = {
  0: { modification: 8, timescale: 12, nextTrackId: 96 },
  1: { modification: 12, timescale: 20, nextTrackId: 108 },
} as const;

/**
 * Read the movie header fields a new chapter track depends on.
 *
 * @param source - Whole-file bytes (where atom offsets point).
 * @param moov - The `moov` atom.
 * @returns The fields, with defaults for a missing or truncated `mvhd`.
 */
export const readMovieHeader = (source: Uint8Array, moov: Atom): MovieHeader => {
  const mvhd = findAtom(moov.children ?? [], ["mvhd"]);
  if (mvhd === undefined || mvhd.payloadSize < 1) {
    return FALLBACK;
  }

  const view = Buffer.from(source.buffer, source.byteOffset, source.byteLength);
  const wide = view.readUInt8(mvhd.payloadOffset) === 1;
  const layout = LAYOUTS[wide ? 1 : 0];
  if (mvhd.payloadSize < layout.timescale + 4) {
    return FALLBACK;
  }

  const readTime = (offset: number): number => {
    if (!wide) {
      return view.readUInt32BE(mvhd.payloadOffset + offset);
    }

    const time = view.readBigUInt64BE(mvhd.payloadOffset + offset);
    return time > 0xffff_ffffn ? 0 : Number(time);
  };

  const nextTrackIdOffset = mvhd.payloadOffset + layout.nextTrackId;
  return {
    timescale: view.readUInt32BE(mvhd.payloadOffset + layout.timescale) || FALLBACK.timescale,
    creationTime: readTime(4),
    modificationTime: readTime(layout.modification),
    ...(mvhd.payloadSize < layout.nextTrackId + 4
      ? {}
      : {
          nextTrackId: { value: view.readUInt32BE(nextTrackIdOffset), offset: nextTrackIdOffset },
        }),
  };
};
