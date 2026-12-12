import type { AudioFormat } from "../../types.js";
import { MAX_ID3V2_CHAPTERS, MAX_NERO_CHAPTERS, MAX_VORBIS_COMMENT_CHAPTERS } from "./constants.js";

/** What a format can keep of a chapter list. */
export type ChapterSupport = {
  /** Whether the format can carry chapters at all. */
  readonly supported: boolean;
  /** `ChapterInfo` fields that survive a write. */
  readonly fields: ReadonlyArray<"endMs" | "title" | "url" | "picture" | "subChapters">;
  /** Maximum number of chapters, when the format has one. */
  readonly maxCount?: number;
  /**
   * A copy of the chapter list that holds fewer chapters than the format as
   * a whole. Set when a format writes the list more than once and only one
   * copy is capped; chapters past `maxCount` are missing from that copy only.
   */
  readonly cappedCopy?: {
    /** Name of the copy, for messages (e.g. `"Nero list"`). */
    readonly name: string;
    /** Maximum number of chapters the copy holds. */
    readonly maxCount: number;
  };
};

/** Formats that cannot carry chapters. */
const UNSUPPORTED: ChapterSupport = { supported: false, fields: [] };

/**
 * ID3v2 `CHAP` / `CTOC`: every field of a chapter survives. The hierarchy
 * does not — the writer lists the leaf chapters in one flat `CTOC`, which
 * holds at most 255 entries.
 */
const ID3V2: ChapterSupport = {
  supported: true,
  fields: ["endMs", "title", "url", "picture"],
  maxCount: MAX_ID3V2_CHAPTERS,
};

/**
 * MP4 writes both Nero (`chpl`) and QuickTime (text track) chapters, so
 * `fields` lists what survives in either. Only the Nero copy is capped (255).
 */
const MP4: ChapterSupport = {
  supported: true,
  fields: ["endMs", "title"],
  cappedCopy: { name: "Nero list", maxCount: MAX_NERO_CHAPTERS },
};

/** Vorbis Comment `CHAPTERxxx` / `CHAPTERxxxNAME` / `CHAPTERxxxURL`. */
const VORBIS_COMMENT: ChapterSupport = {
  supported: true,
  fields: ["title", "url"],
  maxCount: MAX_VORBIS_COMMENT_CHAPTERS,
};

/** Chapter support of each format. */
export const CHAPTER_SUPPORT_BY_FORMAT: Readonly<Record<AudioFormat, ChapterSupport>> = {
  mp3: ID3V2,
  wav: ID3V2,
  aiff: ID3V2,
  mp4: MP4,
  m4a: MP4,
  flac: VORBIS_COMMENT,
  ogg: VORBIS_COMMENT,
  opus: VORBIS_COMMENT,
  wma: UNSUPPORTED,
  ape: UNSUPPORTED,
};

/**
 * Report whether a format can carry chapters and what survives a write.
 *
 * @param format - Format to look up.
 * @returns The chapter support of `format`.
 */
export const getChapterSupport = (format: AudioFormat): ChapterSupport =>
  CHAPTER_SUPPORT_BY_FORMAT[format];
