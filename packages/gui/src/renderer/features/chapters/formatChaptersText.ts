import { formatChapterTime } from "./formatChapterTime.js";
import type { ChapterTextEntry } from "./types.js";

/**
 * Render chapters as timed text: `HH:MM:SS.mmm`, a space and the title, one
 * chapter per line.
 *
 * Same format as the CLI's `mme chapter list --text`. A chapter without a
 * title is written as the time alone, and line breaks inside a title become
 * spaces so each chapter stays on one line. `parseChaptersText` reads the
 * output back.
 *
 * @param entries - Chapters to render, in the order to write them.
 * @returns The text, newline-terminated; empty for an empty list.
 */
export const formatChaptersText = (entries: readonly ChapterTextEntry[]): string =>
  entries
    .map(({ startMs, title }) => {
      const oneLine = title.replace(/\s*[\r\n]+\s*/g, " ").trim();
      const time = formatChapterTime(startMs);
      return oneLine === "" ? `${time}\n` : `${time} ${oneLine}\n`;
    })
    .join("");
