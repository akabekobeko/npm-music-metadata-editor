import { Buffer } from "node:buffer";
import { buildAtom } from "../../../formats/mp4/writeMp4/buildAtom.js";

/** Ticks per second of the chapter track: durations are stored in milliseconds. */
const CHAPTER_TIMESCALE = 1000;

/** Largest value of the 32-bit fields used throughout the track. */
const UINT32_MAX = 0xffff_ffff;

/** Identity transformation matrix, as found in `tkhd` and the `text` media header. */
const IDENTITY_MATRIX: Uint8Array = Buffer.from(
  "000100000000000000000000000000000001000000000000000000000000000040000000",
  "hex",
);

/** Arguments for {@link buildChapterTrak}. */
type Args = {
  /** `track_ID` of the new track. */
  readonly trackId: number;
  /** Duration of each chapter in milliseconds, from `computeChapterDurations`. */
  readonly durationsMs: readonly number[];
  /** Size of each sample in bytes, from `buildChapterSamples`. */
  readonly sampleSizes: readonly number[];
  /** Absolute offset of the first sample in the finished file. */
  readonly chunkOffset: number;
  /** Ticks per second of the movie (`mvhd`), the unit of the `tkhd` duration. */
  readonly movieTimescale: number;
  /** Creation time for `tkhd` / `mdhd`, in seconds since 1904. */
  readonly creationTime: number;
  /** Modification time for `tkhd` / `mdhd`, in seconds since 1904. */
  readonly modificationTime: number;
  /** An `edts` atom to carry over from the track being replaced, when it had one. */
  readonly edts?: Uint8Array;
};

/**
 * Build the `trak` of a QuickTime chapter track: a text track with one
 * sample per chapter, all in a single chunk.
 *
 * The atoms and their fixed bytes follow ATL.NET's `writeQTChaptersTrack`
 * (itself modelled on files written by Apple tools):
 *
 * - `tkhd`: version 0, flags 7 (enabled, in movie, in preview), layer 2
 * - `mdia`: `mdhd` (timescale 1000, language `und`), `hdlr` (`text`,
 *   "Chapter titles"), `minf`
 * - `minf`: `gmhd` (`gmin` + `text`), `dinf` / `dref` (one self-reference),
 *   `stbl`
 * - `stbl`: `stsd` (one `text` description), `stts` (one entry per chapter),
 *   `stsc` (every sample in chunk 1), `stsz`, and `stco`
 *
 * Unlike ATL.NET, the chunk offset is written as `co64` once it no longer
 * fits 32 bits, and the times are passed in instead of taken from the clock,
 * so the same input always gives the same bytes.
 *
 * @returns The complete `trak` atom.
 */
export const buildChapterTrak = ({
  trackId,
  durationsMs,
  sampleSizes,
  chunkOffset,
  movieTimescale,
  creationTime,
  modificationTime,
  edts,
}: Args): Uint8Array => {
  const totalMs = durationsMs.reduce((sum, duration) => sum + duration, 0);
  // A movie timescale finer than milliseconds can push a long track past 32
  // bits; the largest value is what QuickTime uses for "unknown".
  const movieDuration = Math.min(Math.round((totalMs * movieTimescale) / 1000), UINT32_MAX);

  const tkhd = buildAtom(
    "tkhd",
    Buffer.concat([
      u32(7, creationTime, modificationTime, trackId, 0, movieDuration, 0, 0),
      // layer 2, alternate group 0, volume 0, reserved
      Buffer.from([0, 2, 0, 0, 0, 0, 0, 0]),
      IDENTITY_MATRIX,
      // width, height
      u32(0, 0),
    ]),
  );
  const mdhd = buildAtom(
    "mdhd",
    Buffer.concat([
      u32(0, creationTime, modificationTime, CHAPTER_TIMESCALE, totalMs),
      // language "und" (packed ISO-639-2/T), quality 0
      Buffer.from([0x55, 0xc4, 0, 0]),
    ]),
  );
  const hdlr = buildAtom(
    "hdlr",
    Buffer.concat([
      u32(0, 0),
      Buffer.from("text", "latin1"),
      u32(0, 0, 0),
      Buffer.from("Chapter titles\0", "latin1"),
    ]),
  );
  const minf = buildAtom(
    "minf",
    Buffer.concat([
      BASE_MEDIA_HEADER,
      DATA_INFORMATION,
      buildSampleTable({ durationsMs, sampleSizes, chunkOffset }),
    ]),
  );
  const mdia = buildAtom("mdia", Buffer.concat([mdhd, hdlr, minf]));
  return buildAtom("trak", Buffer.concat([tkhd, ...(edts === undefined ? [] : [edts]), mdia]));
};

/**
 * Encode big-endian u32 values.
 *
 * @param values - Values to encode, each within 32 bits.
 * @returns The values, four bytes each.
 */
const u32 = (...values: number[]): Buffer => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => {
    out.writeUInt32BE(value, index * 4);
  });

  return out;
};

/**
 * `gmhd`: the base media information header of a QuickTime text track.
 * `gmin` (graphics mode 0x40, opcolor 0x8000 ×3, balance 0) and a `text`
 * atom holding the identity matrix.
 */
const BASE_MEDIA_HEADER: Uint8Array = buildAtom(
  "gmhd",
  Buffer.concat([
    buildAtom("gmin", Buffer.from("00000000004080008000800000000000", "hex")),
    buildAtom("text", IDENTITY_MATRIX),
  ]),
);

/** `dinf` / `dref` with a single `url ` entry flagged as "data is in this file". */
const DATA_INFORMATION: Uint8Array = buildAtom(
  "dinf",
  buildAtom("dref", Buffer.concat([u32(0, 1), buildAtom("url ", u32(1))])),
);

/**
 * `stsd` with one `text` sample description: data reference index 1, display
 * flags 1, justification 1, and zeroes for the colours, text box and font.
 */
const SAMPLE_DESCRIPTION: Uint8Array = buildAtom(
  "stsd",
  Buffer.concat([
    u32(0, 1),
    buildAtom(
      "text",
      Buffer.concat([
        // reserved (6), data reference index
        Buffer.from([0, 0, 0, 0, 0, 0, 0, 1]),
        // display flags, text justification
        u32(1, 1),
        // background colour (6), default text box (8), reserved (8), font
        // number (2), font face (2), reserved (3), foreground colour (6)
        Buffer.alloc(35),
      ]),
    ),
  ]),
);

/** Arguments for {@link buildSampleTable}. */
type SampleTableArgs = Pick<Args, "durationsMs" | "sampleSizes" | "chunkOffset">;

/**
 * Build `stbl`: every sample sits in one chunk, so `stsc` and the chunk
 * offset table have a single entry each.
 *
 * @returns The complete `stbl` atom.
 */
const buildSampleTable = ({
  durationsMs,
  sampleSizes,
  chunkOffset,
}: SampleTableArgs): Uint8Array => {
  const stts = buildAtom(
    "stts",
    u32(0, durationsMs.length, ...durationsMs.flatMap((duration) => [1, duration])),
  );
  const stsc = buildAtom("stsc", u32(0, 1, 1, sampleSizes.length, 1));
  const stsz = buildAtom("stsz", u32(0, 0, sampleSizes.length, ...sampleSizes));
  return buildAtom(
    "stbl",
    Buffer.concat([SAMPLE_DESCRIPTION, stts, stsc, stsz, buildChunkOffset(chunkOffset)]),
  );
};

/**
 * Build the chunk offset table for the single chunk: `stco` while the offset
 * fits 32 bits, `co64` beyond.
 *
 * @param chunkOffset - Absolute offset of the chunk.
 * @returns The `stco` or `co64` atom.
 */
const buildChunkOffset = (chunkOffset: number): Uint8Array => {
  if (chunkOffset <= UINT32_MAX) {
    return buildAtom("stco", u32(0, 1, chunkOffset));
  }

  const wide = Buffer.alloc(8);
  wide.writeBigUInt64BE(BigInt(chunkOffset), 0);
  return buildAtom("co64", Buffer.concat([u32(0, 1), wide]));
};
