import type { ChapterInfo } from "@mme/ipc";
import { flattenChapters } from "./flattenChapters.js";
import { formatChapterTime } from "./formatChapterTime.js";
import type { ChapterDraftRow } from "./types.js";

/**
 * Turn a chapter list into the rows of the Chapters dialog.
 *
 * A hierarchy is flattened to its leaf chapters. Rows are ordered by start
 * time (chapters sharing one keep their order), each remembers the chapter it
 * came from in `sourceId`, and a missing title or URL becomes an empty string.
 *
 * @param chapters - Chapters of the track.
 * @returns One row per leaf chapter, in start-time order.
 */
export const chaptersToDraft = (chapters: readonly ChapterInfo[]): ChapterDraftRow[] =>
  flattenChapters(chapters)
    .toSorted((a, b) => a.startMs - b.startMs)
    .map((chapter) => ({
      key: globalThis.crypto.randomUUID(),
      sourceId: chapter.id,
      start: formatChapterTime(chapter.startMs),
      title: chapter.title ?? "",
      url: chapter.url ?? "",
    }));
