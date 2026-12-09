/** `Warning.code` attached when Nero and QuickTime chapters disagree in count or start times. */
export const MP4_CHAPTER_MISMATCH_WARNING_CODE = "mp4-chapter-mismatch";

/** `Warning.code` attached when a chapter structure is broken and was skipped or cut short. */
export const MP4_CHAPTER_MALFORMED_WARNING_CODE = "mp4-chapter-malformed";

/** `Warning.code` attached when chapters past a read limit were dropped. */
export const MP4_CHAPTER_TRUNCATED_WARNING_CODE = "mp4-chapter-truncated";

/**
 * `Warning.code` attached when the file has a chapter picture track.
 *
 * The pictures are not read, and rewriting the chapters discards them, so
 * callers check for this code before saving chapters.
 */
export const MP4_CHAPTER_PICTURES_WARNING_CODE = "mp4-chapter-pictures";
