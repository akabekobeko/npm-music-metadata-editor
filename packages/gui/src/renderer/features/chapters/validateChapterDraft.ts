import { parseTimeInput } from "../lyrics/parseTimeInput.js";
import { MAX_CHAPTER_ROWS } from "./constants.js";
import type { ChapterDraftRow, ChapterDraftValidation, ChapterRowError } from "./types.js";

/** Arguments for {@link validateChapterDraft}. */
type Args = {
  /** Rows of the dialog. */
  readonly rows: readonly ChapterDraftRow[];
  /** Track duration in milliseconds, when known. */
  readonly durationMs?: number;
};

/**
 * Check the rows of the Chapters dialog before they are applied.
 *
 * A row is in error when its start time cannot be read, when another row has
 * the same start time (every such row is marked), or when it starts at or
 * past the end of the track. The duration check is skipped when the duration
 * is unknown or zero. More than {@link MAX_CHAPTER_ROWS} rows is an error of
 * the list as a whole.
 *
 * @returns The errors per row and for the list; `ok` when there are none.
 */
export const validateChapterDraft = ({ rows, durationMs }: Args): ChapterDraftValidation => {
  const starts = rows.map((row) => parseTimeInput(row.start));
  const counts = new Map<number, number>();
  for (const startMs of starts) {
    if (startMs !== null) {
      counts.set(startMs, (counts.get(startMs) ?? 0) + 1);
    }
  }

  const errorOf = (startMs: number | null): ChapterRowError | undefined => {
    if (startMs === null) {
      return "invalidStart";
    }

    if ((counts.get(startMs) ?? 0) > 1) {
      return "duplicateStart";
    }

    const hasDuration = durationMs !== undefined && durationMs > 0;
    return hasDuration && startMs >= durationMs ? "beyondDuration" : undefined;
  };

  const rowErrors = new Map<string, ChapterRowError>();
  rows.forEach((row, index) => {
    const error = errorOf(starts[index] ?? null);
    if (error !== undefined) {
      rowErrors.set(row.key, error);
    }
  });

  const tooMany = rows.length > MAX_CHAPTER_ROWS;
  return { ok: rowErrors.size === 0 && !tooMany, rowErrors, tooMany };
};
