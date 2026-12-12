import { parseTimeInput } from "../lyrics/parseTimeInput.js";
import { formatChapterTime } from "./formatChapterTime.js";
import type { ChapterDraftRow, ChapterTextEntry } from "./types.js";

/** Arguments for {@link importChapterRows}. */
type Args = {
  /** Rows currently in the dialog. */
  readonly current: readonly ChapterDraftRow[];
  /** Chapters read from the imported text. */
  readonly imported: readonly ChapterTextEntry[];
};

/**
 * Build the rows that replace the list after a timed-text import.
 *
 * The times and titles come from the text. Timed text has no URL, picture or
 * id, so an imported chapter that starts exactly where a current row does
 * takes that row's `sourceId` and `url`: exporting, editing titles in a text
 * editor and importing again does not lose them. A current row is matched at
 * most once, and chapters at other times start without either.
 *
 * @returns The new rows, in start-time order.
 */
export const importChapterRows = ({ current, imported }: Args): ChapterDraftRow[] => {
  const available = new Map<number, ChapterDraftRow>();
  for (const row of current) {
    const startMs = parseTimeInput(row.start);
    if (startMs !== null && !available.has(startMs)) {
      available.set(startMs, row);
    }
  }

  return imported
    .toSorted((a, b) => a.startMs - b.startMs)
    .map((entry): ChapterDraftRow => {
      const match = available.get(entry.startMs);
      available.delete(entry.startMs);
      return {
        key: globalThis.crypto.randomUUID(),
        ...(match?.sourceId === undefined ? {} : { sourceId: match.sourceId }),
        start: formatChapterTime(entry.startMs),
        title: entry.title,
        url: match?.url ?? "",
      };
    });
};
