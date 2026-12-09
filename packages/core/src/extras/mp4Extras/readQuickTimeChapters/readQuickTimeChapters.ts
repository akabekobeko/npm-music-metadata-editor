import { Buffer } from "node:buffer";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import type { Warning } from "../../../types.js";
import { utf16beDecoder, utf16leDecoder } from "../../../utils/encoding/decoders.js";
import { MAX_QUICKTIME_CHAPTERS } from "../../chapter/constants.js";
import {
  MP4_CHAPTER_MALFORMED_WARNING_CODE,
  MP4_CHAPTER_TRUNCATED_WARNING_CODE,
} from "../constants.js";
import type { Mp4ChapterEntry, QuickTimeChapterReadResult } from "../types.js";
import { collectTracks } from "./collectTracks.js";
import { readSampleTable } from "./readSampleTable.js";
import { resolveChapterTracks } from "./resolveChapterTracks.js";
import type { Mp4Sample, Mp4Track } from "./types.js";

/**
 * Read QuickTime chapters: the text track that another track points at
 * through `tref` / `chap`, one sample per chapter.
 *
 * - A chapter starts where the durations of the preceding samples add up to
 *   and lasts for its own sample's duration, so the first one starts at 0.
 * - Ticks become milliseconds as `Math.round(ticks * 1000 / timescale)`.
 * - `edts` (edit lists) and `href` (chapter URLs) are not applied.
 * - Chapter picture tracks are reported by ID only; their samples are not read.
 *
 * When the title track lacks `mdhd` or its sample table, has a zero
 * timescale, or has a sample table that is inconsistent or points outside
 * the file, no chapters are returned and a warning says why.
 *
 * @param source - Whole-file bytes (where atom offsets point).
 * @param tree - Parsed top-level atoms from `parseAtomTree`.
 * @returns The chapters, the picture track IDs and any warnings. Never throws.
 */
export const readQuickTimeChapters = (
  source: Uint8Array,
  tree: readonly Atom[],
): QuickTimeChapterReadResult => {
  const moov = tree.find((atom) => atom.type === "moov");
  const tracks = moov === undefined ? undefined : resolveChapterTracks(collectTracks(source, moov));
  const pictureTrackIds = (tracks?.pictureTracks ?? [])
    .map((track) => track.trackId)
    .filter((id) => id !== undefined);
  if (tracks?.titleTrack === undefined) {
    return { found: false, chapters: [], warnings: [], pictureTrackIds };
  }

  const table = readTitleTrack(source, tracks.titleTrack);
  if (typeof table === "string") {
    const warning: Warning = {
      severity: "warn",
      code: MP4_CHAPTER_MALFORMED_WARNING_CODE,
      message: `QuickTime chapters (text track): skipped, ${table}`,
    };
    return { found: false, chapters: [], warnings: [warning], pictureTrackIds };
  }

  const warnings: Warning[] =
    table.declaredCount > table.samples.length
      ? [
          {
            severity: "warn",
            code: MP4_CHAPTER_TRUNCATED_WARNING_CODE,
            message: `QuickTime chapters (text track): read the first ${MAX_QUICKTIME_CHAPTERS} of ${table.declaredCount}`,
          },
        ]
      : [];
  return { found: true, chapters: toChapters(source, table), warnings, pictureTrackIds };
};

/** Timescale and samples of a usable title track. */
type TitleTable = {
  /** Ticks per second; never 0. */
  timescale: number;
  /** Samples in decoding order, each inside the file. */
  samples: readonly Mp4Sample[];
  /** Sample count the track declares. */
  declaredCount: number;
};

/**
 * Gather what is needed to read the titles of a text track.
 *
 * @param source - Whole-file bytes.
 * @param track - The title track.
 * @returns The timescale and samples, or the reason the track cannot be read.
 */
const readTitleTrack = (source: Uint8Array, track: Mp4Track): TitleTable | string => {
  if (track.timescale === undefined) {
    return "mdhd is missing";
  }

  if (track.timescale === 0) {
    return "the timescale is 0";
  }

  if (track.stbl === undefined) {
    return "stbl is missing";
  }

  const table = readSampleTable(source, track.stbl);
  return table.ok
    ? { timescale: track.timescale, samples: table.samples, declaredCount: table.declaredCount }
    : table.reason;
};

/**
 * Turn the samples of a title track into chapters.
 *
 * @param source - Whole-file bytes.
 * @param table - Timescale and samples of the title track.
 * @returns One chapter per sample, in order.
 */
const toChapters = (source: Uint8Array, { timescale, samples }: TitleTable): Mp4ChapterEntry[] => {
  const toMs = (ticks: number): number => Math.round((ticks * 1000) / timescale);
  let ticks = 0;
  return samples.map((sample) => {
    const startMs = toMs(ticks);
    ticks += sample.durationTicks;
    return { startMs, endMs: toMs(ticks), title: decodeTitle(source, sample) };
  });
};

/**
 * Decode the title of one text sample: a u16 byte length followed by the
 * text. Anything after the text (typically an `encd` atom) is ignored.
 *
 * The text is UTF-8 unless it starts with a UTF-16 byte order mark, which is
 * how FFmpeg's `mov_read_chapters` tells the two apart. A length that runs
 * past the sample is clamped to the sample.
 *
 * @param source - Whole-file bytes.
 * @param sample - The sample; already known to lie inside `source`.
 * @returns The title; empty when the sample holds none.
 */
const decodeTitle = (source: Uint8Array, sample: Mp4Sample): string => {
  if (sample.size < 2) {
    return "";
  }

  const view = Buffer.from(source.buffer, source.byteOffset + sample.offset, sample.size);
  const text = view.subarray(2, 2 + Math.min(view.readUInt16BE(0), sample.size - 2));
  const mark = text.length < 2 ? undefined : text.readUInt16BE(0);
  if (mark === 0xfeff) {
    return utf16beDecoder.decode(text.subarray(2));
  }

  if (mark === 0xfffe) {
    return utf16leDecoder.decode(text.subarray(2));
  }

  return text.toString("utf8");
};
