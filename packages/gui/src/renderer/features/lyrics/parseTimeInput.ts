/**
 * Read the fraction digits of a time as milliseconds.
 *
 * @param fraction - Up to three digits after the separator; may be empty.
 * @returns Milliseconds (`"5"` is 500, `"05"` is 50).
 */
const fractionToMs = (fraction: string): number =>
  fraction === "" ? 0 : Number.parseInt(`${fraction}000`.slice(0, 3), 10);

/**
 * Parse a time typed into a time cell: the synchronized-lyrics tab and the
 * Chapters dialog.
 *
 * Accepted forms:
 *
 * - `h:mm:ss(.SSS)?` — hours of any width, minutes and seconds up to 59.
 * - `mm:ss(.SSS)?` — minutes are unconstrained on the high end so very long
 *   files can be written without an hour part; seconds up to 59.
 * - `ss(.SSS)?` — bare seconds.
 *
 * Returns `null` for unparseable inputs so the caller can flag the row as
 * invalid without crashing the form.
 *
 * `mm:ss:SSS`, with a colon before a three-digit fraction, is still read as
 * minutes, seconds and milliseconds. With one or two digits after the second
 * colon the input is `h:mm:ss`.
 *
 * @param input - Raw time text (`"1:02:03.500"`, `"01:23.500"`, `"01:23"`,
 *   `"83.500"`).
 * @returns Time offset in milliseconds, or `null` on parse failure.
 */
export const parseTimeInput = (input: string): number | null => {
  const trimmed = input.trim();
  if (trimmed === "") {
    return null;
  }

  const hourMatch = /^(\d+):(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/.exec(trimmed);
  if (hourMatch !== null) {
    const hours = Number.parseInt(hourMatch[1] ?? "0", 10);
    const minutes = Number.parseInt(hourMatch[2] ?? "0", 10);
    const seconds = Number.parseInt(hourMatch[3] ?? "0", 10);
    if (minutes > 59 || seconds > 59) {
      return null;
    }

    return (
      hours * 3_600_000 + minutes * 60_000 + seconds * 1_000 + fractionToMs(hourMatch[4] ?? "")
    );
  }

  const colonMatch = /^(\d+):(\d{1,2})(?:[.:](\d{1,3}))?$/.exec(trimmed);
  if (colonMatch !== null) {
    const minutes = Number.parseInt(colonMatch[1] ?? "0", 10);
    const seconds = Number.parseInt(colonMatch[2] ?? "0", 10);
    if (seconds > 59) {
      return null;
    }

    return minutes * 60_000 + seconds * 1_000 + fractionToMs(colonMatch[3] ?? "");
  }

  const plain = /^(\d+)(?:[.:](\d{1,3}))?$/.exec(trimmed);
  if (plain !== null) {
    const seconds = Number.parseInt(plain[1] ?? "0", 10);
    return seconds * 1_000 + fractionToMs(plain[2] ?? "");
  }

  return null;
};

/**
 * Format a millisecond offset as `mm:ss.SSS` for display in the synchronized
 * tab's editable cells.
 *
 * @param timeMs - Offset in milliseconds.
 * @returns A `mm:ss.SSS` string.
 */
export const formatTimeInput = (timeMs: number): string => {
  const total = Math.max(0, Math.round(timeMs));
  const minutes = Math.floor(total / 60_000);
  const seconds = Math.floor((total % 60_000) / 1_000);
  const ms = total % 1_000;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
};
