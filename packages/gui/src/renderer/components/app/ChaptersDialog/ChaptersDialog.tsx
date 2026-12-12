import type { ChapterInfo } from "@mme/ipc";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MAX_CHAPTER_ROWS } from "@/features/chapters/constants";
import type {
  ChapterDialogSupport,
  ChapterNote,
  ChapterRowError,
  ChapterTextEntry,
} from "@/features/chapters/types";
import { type TranslateFn, useLocale } from "@/features/i18n/useLocale";
import { formatDuration } from "@/features/tracks/formatDuration";
import { basename } from "@/libs/basename";
import { ChapterTable } from "./ChapterTable";
import { ChapterTextExportButton } from "./ChapterTextExportButton";
import { ChapterTextImportButton } from "./ChapterTextImportButton";
import { useChaptersDialog } from "./useChaptersDialog.js";

/** Props for {@link ChaptersDialog}. */
export type ChaptersDialogProps = {
  /** Absolute path of the row being edited; its base name is the subtitle. */
  readonly filePath: string;
  /** Chapters to seed the dialog with. */
  readonly initialChapters: readonly ChapterInfo[];
  /** Track duration in milliseconds, when known. */
  readonly durationMs: number | undefined;
  /** What the track's format keeps of a chapter list. */
  readonly support: ChapterDialogSupport;
  /** Whether the file has chapter pictures that a chapter write removes. */
  readonly hasChapterPictures: boolean;
  /** Whether the user already allowed those pictures to be removed. */
  readonly initialOverwritePictures: boolean;
  /** Commit the edited chapters, with the permission to remove chapter pictures. */
  readonly onApply: (chapters: readonly ChapterInfo[], overwriteChapterPictures: boolean) => void;
  /** Close the dialog without applying. */
  readonly onClose: () => void;
  /** Surface a transient status message (toast). */
  readonly onNotify: (message: string) => void;
};

/** Arguments for {@link noteText}. */
type NoteTextArgs = {
  /** Note to word. */
  readonly note: ChapterNote;
  /** Display name of the format. */
  readonly format: string;
  /** Bound translation helper. */
  readonly t: TranslateFn;
};

/**
 * Word a note for display under the table.
 *
 * @returns The localized sentence.
 */
const noteText = ({ note, format, t }: NoteTextArgs): string => {
  if (note.kind === "maxChapters") {
    return t("chapters.note.maxChapters", { format, max: note.maxCount });
  }

  if (note.kind === "cappedCopy") {
    return t("chapters.note.cappedCopy", { format, max: note.maxCount, name: note.name });
  }

  return note.kind === "firstNotAtZero"
    ? t("chapters.note.firstNotAtZero", { format })
    : t("chapters.note.hierarchyLost");
};

/**
 * Modal editor for the chapters of a single track.
 *
 * Shows the chapters as a flat list ordered by start time, with Add, remove,
 * timed-text Import / Export and inline editing of start, title and URL.
 * Apply validates the rows and stops on an error; notes about what the format
 * will not keep are shown without blocking. When the file has chapter
 * pictures, Apply stays disabled until the user ticks the checkbox that
 * allows their removal.
 *
 * @returns The dialog markup.
 */
export function ChaptersDialog({
  filePath,
  initialChapters,
  durationMs,
  support,
  hasChapterPictures,
  initialOverwritePictures,
  onApply,
  onClose,
  onNotify,
}: ChaptersDialogProps) {
  const state = useChaptersDialog({
    filePath,
    initialChapters,
    durationMs,
    support,
    hasChapterPictures,
    initialOverwritePictures,
    onApply,
  });
  const { t } = useLocale();
  const overwriteId = useId();
  const { rows, rowErrors, notes } = state;
  const errorKinds = [...new Set<ChapterRowError>(rowErrors.values())];

  const handleImport = (entries: readonly ChapterTextEntry[]): void => {
    state.handleImport(entries);
    onNotify(t("chapters.imported", { count: entries.length }));
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("chapters.title")}</DialogTitle>
          <DialogDescription>{basename(filePath)}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={state.handleAdd}>
            {t("chapters.add")}
          </Button>
          <ChapterTextImportButton onImport={handleImport} onError={onNotify} />
          <ChapterTextExportButton
            defaultName={state.exportFileName}
            entries={state.textEntries}
            onError={onNotify}
            onSuccess={onNotify}
          />
          <span className="ml-auto text-xs text-muted-foreground">
            {t(rows.length === 1 ? "chapters.count.singular" : "chapters.count.plural", {
              count: rows.length,
            })}
          </span>
        </div>
        <ChapterTable
          rows={rows}
          rowErrors={rowErrors}
          urlEditable={support.urlEditable}
          onStartChange={state.handleStartChange}
          onStartCommit={state.handleStartCommit}
          onTitleChange={state.handleTitleChange}
          onUrlChange={state.handleUrlChange}
          onRemove={state.handleRemove}
        />
        {(errorKinds.length > 0 || state.tooMany) && (
          <ul role="alert" className="flex flex-col gap-1 text-xs text-destructive">
            {errorKinds.map((kind) => (
              <li key={kind}>
                {t(`chapters.error.${kind}`, { duration: formatDuration(durationMs) ?? "" })}
              </li>
            ))}
            {state.tooMany && (
              <li>{t("chapters.error.tooMany", { max: MAX_CHAPTER_ROWS, count: rows.length })}</li>
            )}
          </ul>
        )}
        {notes.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {notes.map((note) => (
              <li key={note.kind}>⚠ {noteText({ note, format: support.formatName, t })}</li>
            ))}
          </ul>
        )}
        {hasChapterPictures && (
          <div className="flex flex-col gap-1 text-sm">
            <label htmlFor={overwriteId} className="flex items-center gap-2">
              <input
                id={overwriteId}
                type="checkbox"
                checked={state.overwritePictures}
                onChange={(event) => state.setOverwritePictures(event.target.checked)}
              />
              {t("chapters.overwritePictures.label")}
            </label>
            <p className="text-xs text-muted-foreground">{t("chapters.overwritePictures.hint")}</p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={state.handleApply} disabled={state.applyDisabled}>
            {t("common.apply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
