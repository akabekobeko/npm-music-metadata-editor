/**
 * Format milliseconds as a Vorbis Comment chapter time, `HH:MM:SS.mmm`.
 *
 * Hours, minutes and seconds are zero-padded to two digits and milliseconds
 * to three; from 100 hours on the hour part simply grows. Fractional
 * milliseconds are dropped. Writers validate chapter times beforehand, so a
 * negative or non-finite value is not expected here and formats as zero.
 *
 * @param ms - Time in milliseconds.
 * @returns The formatted time. Never throws.
 */
export const formatChapterTimecode = (ms: number): string => {
  const totalMs = Number.isFinite(ms) ? Math.max(0, Math.floor(ms)) : 0;
  const totalSeconds = Math.floor(totalMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = totalSeconds % 60;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(totalMs % 1000, 3)}`;
};

/**
 * Zero-pad a non-negative integer.
 *
 * @param value - Integer to format.
 * @param width - Minimum number of digits.
 * @returns `value` in decimal, left-padded with zeros to `width`.
 */
const pad = (value: number, width: number): string => String(value).padStart(width, "0");
