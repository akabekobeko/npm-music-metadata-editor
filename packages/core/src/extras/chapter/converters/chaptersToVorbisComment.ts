import type { VorbisCommentEntry } from "../../../tags/vorbisComment/types.js";
import type { ChapterInfo } from "../../../types.js";
import { MAX_VORBIS_COMMENT_CHAPTERS } from "../constants.js";
import { flattenChapters } from "../flattenChapters.js";
import { formatChapterTimecode } from "./formatChapterTimecode.js";

/** Width of the zero-padded chapter number in a key (`CHAPTER001`). */
const NUMBER_WIDTH = 3;

/**
 * Encode chapters as Vorbis Comment entries (FLAC, Ogg Vorbis and Opus).
 *
 * - The tree is flattened to its leaves and ordered by `startMs` (chapters
 *   sharing a start time keep their input order).
 * - Numbers are reassigned from `001`; the chapter `id` is not written.
 * - Each chapter emits `CHAPTER<n>`, then `CHAPTER<n>NAME` when it has a
 *   title, then `CHAPTER<n>URL` when it has a url. `endMs` and `picture` have
 *   no field and are dropped.
 * - Only the first 999 chapters are written (what three digits can number
 *   from `001`).
 *
 * @param chapters - Chapters to encode. Not mutated.
 * @returns The entries, in the order they should be written.
 */
export const chaptersToVorbisComment = (chapters: readonly ChapterInfo[]): VorbisCommentEntry[] =>
  flattenChapters(chapters)
    .toSorted((a, b) => a.startMs - b.startMs)
    .slice(0, MAX_VORBIS_COMMENT_CHAPTERS)
    .flatMap(({ startMs, title, url }, index) => {
      const key = `CHAPTER${String(index + 1).padStart(NUMBER_WIDTH, "0")}`;
      return [
        { key, value: formatChapterTimecode(startMs) },
        ...(title === undefined || title === "" ? [] : [{ key: `${key}NAME`, value: title }]),
        ...(url === undefined || url === "" ? [] : [{ key: `${key}URL`, value: url }]),
      ];
    });
