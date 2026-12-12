import type { ChapterTextEntry, ParsedChaptersText } from "./types.js";

/** Byte order mark, as it appears at the start of a decoded UTF-8 document. */
const BOM = "﻿";

/** A line: the time, then optionally whitespace and the title. */
const LINE_PATTERN = /^(\S+)(?:\s+(.*))?$/;

/**
 * `[H+:]M{1,2}:S{1,2}[(.|,)fraction]` — the notation of core's
 * `parseChapterTimecode`, which the CLI's `--text` uses.
 */
const TIMECODE_PATTERN = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d+))?$/;

/**
 * Read a time of a timed-text line.
 *
 * Kept in step with core's `parseChapterTimecode` (see the parity test): the
 * hour part is optional, a fraction of any length is read as a decimal and
 * cut at the millisecond, and minutes and seconds are not range checked.
 *
 * @param text - First word of the line.
 * @returns Milliseconds, or `undefined` when `text` is not a time.
 */
const parseTimecode = (text: string): number | undefined => {
  const match = TIMECODE_PATTERN.exec(text);
  if (match === null) {
    return undefined;
  }

  const [, hours = "0", minutes = "0", seconds = "0", fraction = ""] = match;
  const milliseconds = fraction.slice(0, 3).padEnd(3, "0");
  const totalMs =
    (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000 + Number(milliseconds);
  return Number.isSafeInteger(totalMs) ? totalMs : undefined;
};

/**
 * Parse timed text: one chapter per line, a time followed by the title.
 *
 * ```
 * 00:00:00.000 Intro
 * 00:00:15.000 Creating a new production
 * ```
 *
 * Same format as the CLI's `mme chapter set --text`: the title is the rest of
 * the line and may be missing, blank lines and lines starting with `#` are
 * skipped, and a leading BOM is removed.
 *
 * @param text - Document, decoded as UTF-8.
 * @returns The chapters in line order, or the number of the first line that
 *   does not start with a time.
 */
export const parseChaptersText = (text: string): ParsedChaptersText => {
  const body = text.startsWith(BOM) ? text.slice(BOM.length) : text;
  const entries: ChapterTextEntry[] = [];
  const lines = body.split(/\r?\n/);
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) {
      continue;
    }

    const [, time = "", title = ""] = LINE_PATTERN.exec(line) ?? [];
    const startMs = parseTimecode(time);
    if (startMs === undefined) {
      return { ok: false, line: index + 1 };
    }

    entries.push({ startMs, title });
  }

  return { ok: true, entries };
};
