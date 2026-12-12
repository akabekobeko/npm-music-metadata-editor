import type { ChapterInfo } from "@akabeko/music-metadata-editor";

/**
 * Collect the leaf chapters of a tree, depth first.
 *
 * A parent chapter is a heading that spans its children, so only the leaves
 * are listed — the same flattening core applies when it writes a
 * hierarchy, which no format stores.
 *
 * @param chapters - Chapter tree.
 * @returns The chapters without `subChapters`, in depth-first order.
 */
export const leafChapters = (chapters: readonly ChapterInfo[]): readonly ChapterInfo[] =>
  chapters.flatMap((chapter) =>
    chapter.subChapters === undefined || chapter.subChapters.length === 0
      ? [chapter]
      : leafChapters(chapter.subChapters),
  );
