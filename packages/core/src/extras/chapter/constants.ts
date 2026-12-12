/** Maximum number of chapters a Nero `chpl` atom can carry (its entry count is one byte). */
export const MAX_NERO_CHAPTERS = 255;

/** Maximum UTF-8 byte length of a Nero `chpl` chapter title (its length prefix is one byte). */
export const MAX_NERO_TITLE_BYTES = 255;

/**
 * Maximum number of ID3v2 chapters: the writer lists every `CHAP` in one
 * top-level `CTOC`, whose entry count is one byte.
 */
export const MAX_ID3V2_CHAPTERS = 255;

/** Maximum number of Vorbis Comment chapters (`CHAPTER001` – `CHAPTER999`, a 3-digit index). */
export const MAX_VORBIS_COMMENT_CHAPTERS = 999;

/**
 * Maximum number of QuickTime chapters (text-track samples) read from an MP4
 * file. The format itself has no limit; the cap bounds the work a crafted
 * sample table can demand.
 */
export const MAX_QUICKTIME_CHAPTERS = 10_000;
