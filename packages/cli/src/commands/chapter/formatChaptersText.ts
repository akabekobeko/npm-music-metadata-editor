import { type ChapterInfo, formatChapterTimecode } from "@akabeko/music-metadata-editor";
import { leafChapters } from "./leafChapters.js";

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
