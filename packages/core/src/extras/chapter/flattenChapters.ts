import type { ChapterInfo } from "../../types.js";

/**
 * Flatten a chapter tree into its leaf chapters (depth-first, in declaration order).
 *
 * Formats without a hierarchy (everything except ID3v2) write this list. A
 * parent chapter is a heading that spans its children, so emitting it next to
 * them would produce overlapping time ranges; only chapters without
 * `subChapters` (or with an empty list) are kept.
 *
 * @param chapters - Chapter tree to flatten. Not mutated.
 * @returns The leaf chapters, in depth-first order.
 */
export const flattenChapters = (chapters: readonly ChapterInfo[]): ChapterInfo[] =>
  chapters.flatMap((chapter) =>
    chapter.subChapters === undefined || chapter.subChapters.length === 0
      ? [chapter]
      : flattenChapters(chapter.subChapters),
  );
