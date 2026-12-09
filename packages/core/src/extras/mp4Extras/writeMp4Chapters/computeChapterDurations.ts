import type { ChapterInfo } from "../../../types.js";

/**
 * Work out how long each QuickTime chapter sample lasts, in milliseconds.
 *
 * A text track stores no start times: a chapter starts where the durations
 * before it add up to. So every chapter but the last lasts until the next one
 * starts, which absorbs a gap (or an overlap) between its `endMs` and that
 * start. The last one lasts until its own `endMs`. A duration that would be
 * zero or negative becomes 1 ms, because a sample has to last some time.
 *
 * The first chapter always reads back as starting at 0, whatever its
 * `startMs` is; later chapters keep their distance from it.
 *
 * @param chapters - Leaf chapters in `startMs` order.
 * @returns One duration per chapter, each a whole number of at least 1.
 */
export const computeChapterDurations = (chapters: readonly ChapterInfo[]): number[] =>
  chapters.map((chapter, index) => {
    const end = chapters[index + 1]?.startMs ?? chapter.endMs;
    return Math.max(Math.round(end) - Math.round(chapter.startMs), 1);
  });
