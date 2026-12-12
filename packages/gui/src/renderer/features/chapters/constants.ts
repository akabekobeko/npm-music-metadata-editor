/** Maximum number of chapters the Chapters dialog applies. */
export const MAX_CHAPTER_ROWS = 1000;

/**
 * `Warning.code` core attaches to a track whose file has chapter pictures.
 *
 * Mirrors core's `MP4_CHAPTER_PICTURES_WARNING_CODE`: the Renderer only
 * imports types from the library, so the value is repeated here and pinned to
 * core's by `constants.test.ts`.
 */
export const CHAPTER_PICTURES_WARNING_CODE = "mp4-chapter-pictures";
