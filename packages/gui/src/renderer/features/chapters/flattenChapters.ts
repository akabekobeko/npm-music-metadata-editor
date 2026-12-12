import type { ChapterInfo } from "@mme/ipc";

/**
 * Collect the leaf chapters of a tree, depth first.
 *
 * A parent chapter is a heading that spans its children, so only chapters
 * without `subChapters` are listed — the flattening core applies when it
 * writes a hierarchy to a format without one.
 *
 * @param chapters - Chapter tree.
 * @returns The leaf chapters, in depth-first order.
 */
export const flattenChapters = (chapters: readonly ChapterInfo[]): readonly ChapterInfo[] =>
  chapters.flatMap((chapter) =>
    chapter.subChapters === undefined || chapter.subChapters.length === 0
      ? [chapter]
      : flattenChapters(chapter.subChapters),
  );

/**
 * Report whether a chapter list has a hierarchy.
 *
 * @param chapters - Chapter list.
 * @returns `true` when any chapter has nested chapters.
 */
export const hasChapterHierarchy = (chapters: readonly ChapterInfo[]): boolean =>
  chapters.some((chapter) => chapter.subChapters !== undefined && chapter.subChapters.length > 0);
