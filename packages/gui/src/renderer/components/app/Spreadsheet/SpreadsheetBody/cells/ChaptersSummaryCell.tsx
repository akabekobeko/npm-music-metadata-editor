import { ListOrdered } from "lucide-react";

import type { TrackRow } from "@/features/tracks/types";
import { cn } from "@/libs/utils";

/** Props for {@link ChaptersSummaryCell}. */
export type ChaptersSummaryCellProps = {
  /** Row whose chapters are summarised. */
  readonly row: TrackRow;
  /** Render the cell muted and gate the double-click handler. */
  readonly disabled?: boolean;
  /** Open the chapters editor for the row on double-click. */
  readonly onOpen: (row: TrackRow) => void;
};

/**
 * Cell summarizing the track's chapters as their count (empty for none).
 *
 * Double-click delegates to `onOpen`, which the host wires to the chapters
 * editor dialog (`ChaptersDialog`).
 *
 * @param props - Cell props.
 * @returns The cell content.
 */
export function ChaptersSummaryCell({ row, disabled, onOpen }: ChaptersSummaryCellProps) {
  const count = row.track.chapters.length;
  return (
    <button
      type="button"
      onDoubleClick={() => onOpen(row)}
      disabled={disabled}
      className={cn(
        "flex w-full items-center gap-1.5 truncate text-left",
        disabled && "text-muted-foreground",
      )}
    >
      <ListOrdered className="size-3.5 shrink-0" />
      <span className="truncate">{count === 0 ? "" : count}</span>
    </button>
  );
}
