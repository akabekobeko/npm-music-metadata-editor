import { type ChapterInfo, formatChapterTimecode } from "@akabeko/music-metadata-editor";

/**
 * Collect the leaf chapters of a tree, depth first.
 *
 * A parent chapter is a heading that spans its children, so only the leaves
 * are listed — the same flattening core applies when it writes a hierarchy
 * to a format without one.
 *
 * @param chapters - Chapter tree.
 * @returns The chapters without `subChapters`, in depth-first order.
 */
const leafChapters = (chapters: readonly ChapterInfo[]): readonly ChapterInfo[] =>
  chapters.flatMap((chapter) =>
    chapter.subChapters === undefined || chapter.subChapters.length === 0
      ? [chapter]
      : leafChapters(chapter.subChapters),
  );

/**
 * Render a chapter list as timed text: `HH:MM:SS.mmm`, a space and the
 * title, one chapter per line.
 *
 * Only the start time and the title are written; `url`, `picture`, the end
 * time and the hierarchy are left out (nested chapters are flattened to
 * their leaves). Line breaks inside a title become spaces so each chapter
 * stays on one line. `parseChaptersText` reads the output back.
 *
 * @param chapters - Chapters to render.
 * @returns The text, newline-terminated; empty for an empty list.
 */
export const formatChaptersText = (chapters: readonly ChapterInfo[]): string =>
  leafChapters(chapters)
    .map((chapter) => {
      const title = (chapter.title ?? "").replace(/\s*[\r\n]+\s*/g, " ").trim();
      const time = formatChapterTimecode(chapter.startMs);
      return title === "" ? `${time}\n` : `${time} ${title}\n`;
    })
    .join("");
