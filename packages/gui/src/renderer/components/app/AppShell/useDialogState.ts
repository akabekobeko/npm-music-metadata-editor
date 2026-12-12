import type { ChapterInfo, LyricsInfo, PictureInfo } from "@mme/ipc";
import { type Dispatch, useCallback, useState } from "react";
import { CHAPTER_PICTURES_WARNING_CODE } from "@/features/chapters/constants";
import type { ChapterDialogSupport } from "@/features/chapters/types";
import type { EditAction } from "@/features/edit/store";
import { useLocale } from "@/features/i18n/useLocale";
import type { FormatSupportMap } from "@/features/spreadsheet/types";
import type { TrackRow } from "@/features/tracks/types";

/** Discriminator for the modal currently mounted on top of the spreadsheet. */
export type ActiveDialog =
  | { readonly kind: "pictures"; readonly filePath: string }
  | { readonly kind: "lyrics"; readonly filePath: string }
  | { readonly kind: "chapters"; readonly filePath: string }
  | null;

/** What the Chapters modal needs to know about the active row. */
export type ChaptersDialogContext = {
  /** What the row's format keeps of a chapter list. */
  readonly support: ChapterDialogSupport;
  /** Whether the file has chapter pictures that a chapter write removes. */
  readonly hasChapterPictures: boolean;
  /** Whether the user already allowed those pictures to be removed. */
  readonly overwriteAllowed: boolean;
};

/** Args for {@link useDialogState}. */
type Args = {
  /** Current rows — used to look up `activeRow` from `activeDialog.filePath`. */
  readonly rows: readonly TrackRow[];
  /** Edit reducer dispatch — for `commitPictures` / `commitLyrics` / `commitChapters`. */
  readonly editDispatch: Dispatch<EditAction>;
  /** Format support matrix — gates the open handlers when the format is unsupported. */
  readonly support: FormatSupportMap;
  /** Notification sink used when the open is rejected. */
  readonly notify: (message: string) => void;
};

/** Public surface returned by {@link useDialogState}. */
export type DialogState = {
  /** Currently-mounted dialog (or `null` when none). */
  readonly active: ActiveDialog;
  /** The row whose file path matches `active.filePath`, or `null`. */
  readonly activeRow: TrackRow | null;
  /** Open the Pictures modal for the given row. No-op if format unsupported. */
  readonly openPictures: (row: TrackRow) => void;
  /** Open the Lyrics modal for the given row. No-op if format unsupported. */
  readonly openLyrics: (row: TrackRow) => void;
  /** Open the Chapters modal for the given row. No-op if format unsupported. */
  readonly openChapters: (row: TrackRow) => void;
  /** Close whichever modal is currently mounted. */
  readonly close: () => void;
  /** Commit pictures from the Pictures modal and close it. */
  readonly applyPictures: (pictures: readonly PictureInfo[]) => void;
  /** Commit lyrics from the Lyrics modal and close it. */
  readonly applyLyrics: (lyrics: LyricsInfo | undefined) => void;
  /**
   * Commit chapters from the Chapters modal and close it. The flag records
   * that the user allowed the file's chapter pictures to be removed.
   */
  readonly applyChapters: (
    chapters: readonly ChapterInfo[],
    overwriteChapterPictures: boolean,
  ) => void;
  /** Format and chapter-picture facts of the active row, for the Chapters modal. */
  readonly chaptersContext: ChaptersDialogContext;
  /**
   * Whether the active row's format records a per-picture kind. `false` for
   * containers like MP4 `covr` so the Pictures modal can disable the kind
   * selector instead of letting the user make an edit that can't be saved.
   */
  readonly pictureKindEditable: boolean;
};

/**
 * Drive the Pictures / Lyrics / Chapters modals from a single discriminated state.
 *
 * Programmatic open / close is required (the trigger is a row click far away
 * in the spreadsheet, the close fires on apply / cancel from inside the
 * modal), so `DialogTrigger` from base-ui doesn't fit the topology here.
 * Instead we centralise the `activeDialog` reducer-style state plus its
 * derived `activeRow` lookup, and expose narrow `openPictures` / `openLyrics`
 * / `openChapters` / `close` / `applyPictures` / `applyLyrics` /
 * `applyChapters` handlers.
 *
 * Format-support gating lives here too: opening a modal for a format that
 * can't carry the corresponding metadata flips a transient status toast and
 * does not mount the dialog.
 *
 * @param args - Rows, edit dispatch, support matrix, notify sink.
 * @returns The dialog state plus its handlers.
 */
export const useDialogState = ({ rows, editDispatch, support, notify }: Args): DialogState => {
  const { t } = useLocale();
  const [active, setActive] = useState<ActiveDialog>(null);

  const openPictures = useCallback(
    (row: TrackRow): void => {
      const entry = support.get(row.track.audioFormat);
      if (entry !== undefined && !entry.supportsPictures) {
        notify(t("format.unsupported.pictures", { format: row.track.audioFormat.toUpperCase() }));
        return;
      }

      setActive({ kind: "pictures", filePath: row.filePath });
    },
    [support, notify, t],
  );

  const openLyrics = useCallback(
    (row: TrackRow): void => {
      const entry = support.get(row.track.audioFormat);
      if (entry !== undefined && !entry.supportsLyrics) {
        notify(t("format.unsupported.lyrics", { format: row.track.audioFormat.toUpperCase() }));
        return;
      }

      setActive({ kind: "lyrics", filePath: row.filePath });
    },
    [support, notify, t],
  );

  const openChapters = useCallback(
    (row: TrackRow): void => {
      const entry = support.get(row.track.audioFormat);
      if (entry !== undefined && !entry.supportsChapters) {
        notify(t("format.unsupported.chapters", { format: row.track.audioFormat.toUpperCase() }));
        return;
      }

      setActive({ kind: "chapters", filePath: row.filePath });
    },
    [support, notify, t],
  );

  const close = useCallback((): void => {
    setActive(null);
  }, []);

  const applyPictures = useCallback(
    (pictures: readonly PictureInfo[]): void => {
      setActive((current) => {
        if (current?.kind !== "pictures") {
          return current;
        }

        editDispatch({ type: "commitPictures", filePath: current.filePath, pictures });
        return null;
      });
    },
    [editDispatch],
  );

  const applyLyrics = useCallback(
    (lyrics: LyricsInfo | undefined): void => {
      setActive((current) => {
        if (current?.kind !== "lyrics") {
          return current;
        }

        editDispatch({ type: "commitLyrics", filePath: current.filePath, lyrics });
        return null;
      });
    },
    [editDispatch],
  );

  const applyChapters = useCallback(
    (chapters: readonly ChapterInfo[], overwriteChapterPictures: boolean): void => {
      if (active?.kind !== "chapters") {
        return;
      }

      // Dispatch outside a state updater: React may run an updater twice
      // (StrictMode), and every commit adds an undo-history entry.
      editDispatch({
        type: "commitChapters",
        filePath: active.filePath,
        chapters,
        overwriteChapterPictures,
      });
      setActive(null);
    },
    [active, editDispatch],
  );

  const activeRow =
    active === null ? null : (rows.find((row) => row.filePath === active.filePath) ?? null);

  // Default to editable when the row or its support entry is unknown so an
  // unresolved matrix never over-disables the selector (mirrors the open-gate
  // policy, which only blocks on an explicit `false`).
  const pictureKindEditable =
    activeRow === null
      ? true
      : support.get(activeRow.track.audioFormat)?.supportsPictureKind !== false;

  const activeEntry = activeRow === null ? undefined : support.get(activeRow.track.audioFormat);
  const chaptersContext: ChaptersDialogContext = {
    support: {
      formatName: activeRow?.track.audioFormat.toUpperCase() ?? "",
      urlEditable: activeEntry?.chapterFields.includes("url") ?? false,
      ...(activeEntry?.maxChapters === undefined ? {} : { maxChapters: activeEntry.maxChapters }),
      ...(activeEntry?.chapterCappedCopy === undefined
        ? {}
        : { cappedCopy: activeEntry.chapterCappedCopy }),
      firstChapterStartsAtZero: activeEntry?.firstChapterStartsAtZero ?? false,
    },
    hasChapterPictures:
      activeRow?.track.warnings.some((warning) => warning.code === CHAPTER_PICTURES_WARNING_CODE) ??
      false,
    overwriteAllowed: activeRow?.overwriteChapterPictures === true,
  };

  return {
    active,
    activeRow,
    openPictures,
    openLyrics,
    openChapters,
    close,
    applyPictures,
    applyLyrics,
    applyChapters,
    chaptersContext,
    pictureKindEditable,
  };
};
