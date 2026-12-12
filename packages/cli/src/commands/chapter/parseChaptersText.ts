import { type ChapterDraft, parseChapterTimecode } from "@akabeko/music-metadata-editor";
import { CommanderError } from "commander";
import { validateChapters } from "./validateChapters.js";

/** Byte order mark, as it appears at the start of a decoded UTF-8 document. */
const BOM = "﻿";

/** A line: the time, then optionally whitespace and the title. */
const LINE_PATTERN = /^(\S+)(?:\s+(.*))?$/;

/**
 * Throw a commander usage error so the bin layer maps it to exit code `2`.
 *
 * @param message - User-facing error message.
 * @returns Never; always throws.
 */
const usageError = (message: string): never => {
  throw new CommanderError(2, "mme.usageError", message);
};

/**
 * Parse the `--text` document: one chapter per line, a time followed by the
 * title.
 *
 * ```
 * 00:00:00.000 Intro
 * 00:00:15.000 Creating a new production
 * ```
 *
 * - The time is read by core's `parseChapterTimecode`: `H:MM:SS` or `MM:SS`,
 *   with an optional fraction.
 * - The title is the rest of the line; a line with only a time is a chapter
 *   without a title.
 * - Blank lines and lines starting with `#` are skipped, and a leading BOM
 *   is removed.
 *
 * The result goes through {@link validateChapters}, so two lines with the
 * same time are rejected like duplicate `startMs` values in JSON.
 *
 * @param text - Document, as read from the file or stdin.
 * @returns The chapters, in the order of the lines.
 * @throws {@link CommanderError} naming the line whose time cannot be read.
 */
export const parseChaptersText = (text: string): readonly ChapterDraft[] => {
  const body = text.startsWith(BOM) ? text.slice(BOM.length) : text;
  const chapters = body.split(/\r?\n/).flatMap((rawLine, index): ChapterDraft[] => {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) {
      return [];
    }

    const [, time = "", title = ""] = LINE_PATTERN.exec(line) ?? [];
    const startMs = parseChapterTimecode(time);
    if (startMs === undefined) {
      return usageError(
        `--text: line ${index + 1}: "${time}" is not a time (expected HH:MM:SS.mmm)`,
      );
    }

    return [title === "" ? { startMs } : { startMs, title }];
  });

  validateChapters(chapters);
  return chapters;
};
