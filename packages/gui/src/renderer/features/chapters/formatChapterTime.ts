/**
 * Zero-pad a non-negative integer.
 *
 * @param value - Integer to format.
 * @param width - Minimum number of digits.
 * @returns `value` in decimal, left-padded with zeros to `width`.
 */
const pad = (value: number, width: number): string => String(value).padStart(width, "0");

/**
 * Format milliseconds as a chapter start time, `HH:MM:SS.mmm`.
 *
 * Same notation as core's `formatChapterTimecode` and the CLI's timed text:
 * two digits for hours, minutes and seconds and three for milliseconds; from
 * 100 hours on the hour part grows. A negative or non-finite value formats
 * as zero.
 *
 * @param ms - Time in milliseconds.
 * @returns The formatted time.
 */
export const formatChapterTime = (ms: number): string => {
  const totalMs = Number.isFinite(ms) ? Math.max(0, Math.floor(ms)) : 0;
  const totalSeconds = Math.floor(totalMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = totalSeconds % 60;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(totalMs % 1000, 3)}`;
};
