/**
 * `[H+:]M{1,2}:S{1,2}[(.|,)fraction]`. The hour part is optional because some
 * writers (ATL.NET) drop it below one hour.
 */
const TIMECODE_PATTERN = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d+))?$/;

/** Number of fraction digits that make up a millisecond. */
const MILLISECOND_DIGITS = 3;

/**
 * Parse a Vorbis Comment chapter time (`HH:MM:SS.mmm`) into milliseconds.
 *
 * Accepted variations:
 * - hours of any width, or no hour part at all (`MM:SS.mmm`)
 * - one or two digits for minutes and seconds
 * - no fraction, or a fraction of any length read as a decimal: `.5` and
 *   `.50` are both 500 ms, and digits past the millisecond are dropped
 *   (`.5004` is 500 ms)
 * - `.` or `,` as the decimal separator
 *
 * Surrounding whitespace is ignored. Minutes and seconds are not range
 * checked (`00:75:00` is 75 minutes).
 *
 * @param text - Time as written in the file.
 * @returns Milliseconds, or `undefined` when `text` is not a time or is too
 *   large to represent exactly. Never throws.
 */
export const parseChapterTimecode = (text: string): number | undefined => {
  const match = TIMECODE_PATTERN.exec(text.trim());
  if (match === null) {
    return undefined;
  }

  const [, hours = "0", minutes = "0", seconds = "0", fraction = ""] = match;
  const milliseconds = fraction.slice(0, MILLISECOND_DIGITS).padEnd(MILLISECOND_DIGITS, "0");
  const totalMs =
    (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000 + Number(milliseconds);
  return Number.isSafeInteger(totalMs) ? totalMs : undefined;
};
