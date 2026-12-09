import type { AudioFormat } from "../../types.js";
import { MAX_VORBIS_COMMENT_CHAPTERS } from "./constants.js";

/** What a format can keep of a chapter list. */
export type ChapterSupport = {
  /** Whether the format can carry chapters at all. */
  readonly supported: boolean;
  /** `ChapterInfo` fields that survive a write. */
  readonly fields: ReadonlyArray<"endMs" | "title" | "url" | "picture" | "subChapters">;
  /** Maximum number of chapters, when the format has one. */
  readonly maxCount?: number;
};

/** Formats that cannot carry chapters. */
const UNSUPPORTED: ChapterSupport = { supported: false, fields: [] };

/** ID3v2 `CHAP` / `CTOC`: every field survives and there is no count limit. */
const ID3V2: ChapterSupport = {
  supported: true,
  fields: ["endMs", "title", "url", "picture", "subChapters"],
};

/**
 * MP4 writes both Nero (`chpl`) and QuickTime (text track) chapters, so
 * `fields` lists what survives in either. Only the Nero copy is capped (255).
 */
const MP4: ChapterSupport = { supported: true, fields: ["endMs", "title"] };

/** Vorbis Comment `CHAPTERxxx` / `CHAPTERxxxNAME` / `CHAPTERxxxURL`. */
const VORBIS_COMMENT: ChapterSupport = {
  supported: true,
  fields: ["title", "url"],
  maxCount: MAX_VORBIS_COMMENT_CHAPTERS,
};

/**
 * Chapter support of each format once its reader / writer exists.
 *
 * Not every entry is live yet — see {@link WRITER_PENDING_FORMATS}.
 */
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
 * Formats whose chapter reader / writer has not landed yet.
 *
 * They report "unsupported" until then, so callers never announce a
 * successful chapter write that changed nothing. Remove a format here in the
 * same change that adds its writer.
 */
export const WRITER_PENDING_FORMATS: ReadonlySet<AudioFormat> = new Set([
  "mp4",
  "m4a",
  "flac",
  "ogg",
  "opus",
]);

/**
 * Report whether a format can carry chapters and what survives a write.
 *
 * @param format - Format to look up.
 * @returns The chapter support of `format`.
 */
export const getChapterSupport = (format: AudioFormat): ChapterSupport =>
  WRITER_PENDING_FORMATS.has(format) ? UNSUPPORTED : CHAPTER_SUPPORT_BY_FORMAT[format];
