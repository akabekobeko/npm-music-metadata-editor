import { parseTimeInput } from "../lyrics/parseTimeInput.js";
import type { ChapterDialogSupport, ChapterDraftRow, ChapterNote } from "./types.js";

/** Arguments for {@link describeChapterNotes}. */
type Args = {
  /** Rows of the dialog. */
  readonly rows: readonly ChapterDraftRow[];
  /** What the track's format keeps of a chapter list. */
  readonly support: ChapterDialogSupport;
  /** Whether the chapters the dialog was opened with have a hierarchy. */
  readonly hasHierarchy: boolean;
};

/**
 * List what applying the rows will not keep, for display under the table.
 *
 * None of these stops Apply: the format's count limit (of the format as a
 * whole or of one copy it writes), a first chapter that does not start at
 * zero on a format that reads it back at zero, and a hierarchy that the flat
 * list replaces.
 *
 * @returns The notes, in display order; empty when everything is kept.
 */
export const describeChapterNotes = ({ rows, support, hasHierarchy }: Args): ChapterNote[] => {
  const notes: ChapterNote[] = [];
  const { maxChapters, cappedCopy } = support;

  if (maxChapters !== undefined && rows.length > maxChapters) {
    notes.push({ kind: "maxChapters", maxCount: maxChapters });
  }

  if (cappedCopy !== undefined && rows.length > cappedCopy.maxCount) {
    notes.push({ kind: "cappedCopy", name: cappedCopy.name, maxCount: cappedCopy.maxCount });
  }

  const starts = rows.flatMap((row) => parseTimeInput(row.start) ?? []);
  if (support.firstChapterStartsAtZero && starts.length > 0 && Math.min(...starts) > 0) {
    notes.push({ kind: "firstNotAtZero" });
  }

  if (hasHierarchy) {
    notes.push({ kind: "hierarchyLost" });
  }

  return notes;
};
