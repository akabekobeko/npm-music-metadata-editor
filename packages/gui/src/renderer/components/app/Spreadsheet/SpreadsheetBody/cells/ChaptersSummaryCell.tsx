import { ListOrdered } from "lucide-react";
import type { KeyboardEvent } from "react";

import type { TrackRow } from "@/features/tracks/types";
import { cn } from "@/libs/utils";

/** Props for {@link ChaptersSummaryCell}. */
export type ChaptersSummaryCellProps = {
  /** Row whose chapters are summarised. */
  readonly row: TrackRow;
  /** Render the cell muted, for a format that cannot store chapters. */
  readonly disabled?: boolean;
  /** Open the chapters editor for the row; the host decides whether it can. */
  readonly onOpen: (row: TrackRow) => void;
};

/**
 * Cell summarizing the track's chapters as their count (empty for none).
 *
 * Double-click, or Enter / Space while the button has focus, delegates to
 * `onOpen`, which the host wires to the chapters editor dialog
 * (`ChaptersDialog`). A disabled cell only looks muted (`aria-disabled`): it
 * still calls `onOpen`, so the host can tell the user that the format has no
 * chapters instead of ignoring the gesture.
 *
 * @param props - Cell props.
 * @returns The cell content.
 */
export function ChaptersSummaryCell({ row, disabled, onOpen }: ChaptersSummaryCellProps) {
  const count = row.track.chapters.length;

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }

    // Keep the key away from the spreadsheet's document-level shortcuts.
    event.preventDefault();
    event.stopPropagation();
    onOpen(row);
  };

  return (
    <button
      type="button"
      onDoubleClick={() => onOpen(row)}
      onKeyDown={handleKeyDown}
      aria-disabled={disabled === true ? true : undefined}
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
