import type { ChapterInfo } from "@mme/ipc";
import { useCallback, useMemo, useState } from "react";
import { buildChaptersFromDraft } from "@/features/chapters/buildChaptersFromDraft";
import { chaptersToDraft } from "@/features/chapters/chaptersToDraft";
import { describeChapterNotes } from "@/features/chapters/describeChapterNotes";
import { hasChapterHierarchy } from "@/features/chapters/flattenChapters";
import { formatChapterTime } from "@/features/chapters/formatChapterTime";
import { importChapterRows } from "@/features/chapters/importChapterRows";
import type {
  ChapterDialogSupport,
  ChapterDraftRow,
  ChapterNote,
  ChapterRowError,
  ChapterTextEntry,
} from "@/features/chapters/types";
import { validateChapterDraft } from "@/features/chapters/validateChapterDraft";
import { parseTimeInput } from "@/features/lyrics/parseTimeInput";
import { basename } from "@/libs/basename";

/** Gap between the last chapter and one added with the Add button. */
const ADDED_CHAPTER_GAP_MS = 1000;

/** Args for {@link useChaptersDialog}. */
type Args = {
  /** Absolute path of the row being edited. */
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
};

/** Public surface returned by {@link useChaptersDialog}. */
export type ChaptersDialogState = {
  /** Rows in start-time order. */
  readonly rows: readonly ChapterDraftRow[];
  /** Errors keyed by row `key`. */
  readonly rowErrors: ReadonlyMap<string, ChapterRowError>;
  /** Whether the last Apply found more rows than the dialog accepts. */
  readonly tooMany: boolean;
  /** What applying the rows will not keep. */
  readonly notes: readonly ChapterNote[];
  /** Whether the checkbox allowing the removal of chapter pictures is ticked. */
  readonly overwritePictures: boolean;
  /** Whether Apply is blocked until the checkbox is ticked. */
  readonly applyDisabled: boolean;
  /** Rows as timed-text entries, or `null` while a start time cannot be read. */
  readonly textEntries: readonly ChapterTextEntry[] | null;
  /** Suggested export file name, derived from the source path's stem. */
  readonly exportFileName: string;
  /** Update the text of a row's start cell. */
  readonly handleStartChange: (key: string, value: string) => void;
  /** Read a row's start cell; on success reformat it and re-sort the rows. */
  readonly handleStartCommit: (key: string) => void;
  /** Update a row's title. */
  readonly handleTitleChange: (key: string, value: string) => void;
  /** Update a row's URL. */
  readonly handleUrlChange: (key: string, value: string) => void;
  /** Append a row one second after the last chapter. */
  readonly handleAdd: () => void;
  /** Remove a row. */
  readonly handleRemove: (key: string) => void;
  /** Replace the rows with chapters read from timed text. */
  readonly handleImport: (entries: readonly ChapterTextEntry[]) => void;
  /** Tick or clear the checkbox allowing the removal of chapter pictures. */
  readonly setOverwritePictures: (value: boolean) => void;
  /** Validate the rows and, when they pass, commit them to the host. */
  readonly handleApply: () => void;
};

/**
 * Order rows by start time. Rows sharing a start keep their order, and rows
 * whose start cannot be read go last.
 *
 * @param rows - Rows in any order.
 * @returns A new array in display order.
 */
const sortRows = (rows: readonly ChapterDraftRow[]): readonly ChapterDraftRow[] =>
  rows.toSorted(
    (a, b) =>
      (parseTimeInput(a.start) ?? Number.POSITIVE_INFINITY) -
      (parseTimeInput(b.start) ?? Number.POSITIVE_INFINITY),
  );

/**
 * Whether two drafts hold the same rows with the same text, in the same order.
 *
 * @param a - One draft.
 * @param b - The other draft.
 * @returns `true` when nothing differs.
 */
const isSameDraft = (a: readonly ChapterDraftRow[], b: readonly ChapterDraftRow[]): boolean =>
  a.length === b.length &&
  a.every((row, index) => {
    const other = b[index];
    return (
      other !== undefined &&
      row.key === other.key &&
      row.start === other.start &&
      row.title === other.title &&
      row.url === other.url
    );
  });

/**
 * Return `errors` without the entry for `key`.
 *
 * @param errors - Current row errors.
 * @param key - Row whose error is cleared.
 * @returns The same map when `key` has no error; otherwise a copy without it.
 */
const withoutError = (
  errors: ReadonlyMap<string, ChapterRowError>,
  key: string,
): ReadonlyMap<string, ChapterRowError> => {
  if (!errors.has(key)) {
    return errors;
  }

  const next = new Map(errors);
  next.delete(key);
  return next;
};

/**
 * Owns every piece of state the {@link ChaptersDialog} component needs.
 *
 * The rows hold the text being typed; nothing is converted to chapters until
 * Apply. A start cell is read when it loses focus: a readable time is
 * reformatted as `HH:MM:SS.mmm` and the rows are sorted again, an unreadable
 * one marks the row. Apply validates every row, shows the errors and stops,
 * or builds the chapters with {@link buildChaptersFromDraft} and hands them
 * to the host. Editing a row clears its error. A flat list applied without a
 * change is handed back exactly as it was loaded.
 *
 * @param args - Component props passed straight through.
 * @returns The view-model the component renders against.
 */
export const useChaptersDialog = ({
  filePath,
  initialChapters,
  durationMs,
  support,
  hasChapterPictures,
  initialOverwritePictures,
  onApply,
}: Args): ChaptersDialogState => {
  const [initialRows] = useState<readonly ChapterDraftRow[]>(() =>
    chaptersToDraft(initialChapters),
  );
  const [rows, setRows] = useState(initialRows);
  const hasHierarchy = useMemo(() => hasChapterHierarchy(initialChapters), [initialChapters]);
  const [rowErrors, setRowErrors] = useState<ReadonlyMap<string, ChapterRowError>>(new Map());
  const [tooMany, setTooMany] = useState(false);
  const [overwritePictures, setOverwritePictures] = useState(initialOverwritePictures);

  const patchRow = useCallback((key: string, patch: Partial<ChapterDraftRow>): void => {
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }, []);

  const handleStartChange = useCallback(
    (key: string, value: string): void => {
      patchRow(key, { start: value });
      setRowErrors((prev) => withoutError(prev, key));
    },
    [patchRow],
  );

  const handleStartCommit = useCallback(
    (key: string): void => {
      const startMs = parseTimeInput(rows.find((row) => row.key === key)?.start ?? "");
      if (startMs === null) {
        setRowErrors((prev) => new Map(prev).set(key, "invalidStart"));
        return;
      }

      const start = formatChapterTime(startMs);
      setRows((prev) => sortRows(prev.map((row) => (row.key === key ? { ...row, start } : row))));
    },
    [rows],
  );

  const handleTitleChange = useCallback(
    (key: string, value: string): void => patchRow(key, { title: value }),
    [patchRow],
  );

  const handleUrlChange = useCallback(
    (key: string, value: string): void => patchRow(key, { url: value }),
    [patchRow],
  );

  const handleAdd = useCallback((): void => {
    setRows((prev) => {
      const starts = prev.flatMap((row) => parseTimeInput(row.start) ?? []);
      const startMs = starts.length === 0 ? 0 : Math.max(...starts) + ADDED_CHAPTER_GAP_MS;
      const added: ChapterDraftRow = {
        key: globalThis.crypto.randomUUID(),
        start: formatChapterTime(startMs),
        title: "",
        url: "",
      };
      return sortRows([...prev, added]);
    });
  }, []);

  const handleRemove = useCallback((key: string): void => {
    setRows((prev) => prev.filter((row) => row.key !== key));
    setRowErrors((prev) => withoutError(prev, key));
    setTooMany(false);
  }, []);

  const handleImport = useCallback((entries: readonly ChapterTextEntry[]): void => {
    setRows((prev) => importChapterRows({ current: prev, imported: entries }));
    setRowErrors(new Map());
    setTooMany(false);
  }, []);

  const applyDisabled = hasChapterPictures && !overwritePictures;

  const handleApply = useCallback((): void => {
    if (applyDisabled) {
      return;
    }

    const validation = validateChapterDraft({
      rows,
      ...(durationMs === undefined ? {} : { durationMs }),
    });
    setRowErrors(validation.rowErrors);
    setTooMany(validation.tooMany);
    if (!validation.ok) {
      return;
    }

    // An untouched flat list is applied as it was loaded. Rebuilding it would
    // sort chapters that the file stores out of start order and mark the row
    // dirty with nothing edited. A hierarchy is always replaced by the list.
    const chapters =
      !hasHierarchy && isSameDraft(rows, initialRows)
        ? initialChapters
        : buildChaptersFromDraft({
            rows,
            origin: initialChapters,
            ...(durationMs === undefined ? {} : { durationMs }),
          });
    onApply(chapters, hasChapterPictures && overwritePictures);
  }, [
    applyDisabled,
    rows,
    initialRows,
    hasHierarchy,
    durationMs,
    initialChapters,
    onApply,
    hasChapterPictures,
    overwritePictures,
  ]);

  const notes = useMemo(
    () => describeChapterNotes({ rows, support, hasHierarchy }),
    [rows, support, hasHierarchy],
  );

  const textEntries = useMemo((): readonly ChapterTextEntry[] | null => {
    const entries = rows.flatMap((row): ChapterTextEntry[] => {
      const startMs = parseTimeInput(row.start);
      return startMs === null ? [] : [{ startMs, title: row.title }];
    });
    return entries.length === rows.length ? entries : null;
  }, [rows]);

  const exportFileName = `${basename(filePath).replace(/\.[^.]+$/, "")}.chapters.txt`;

  return {
    rows,
    rowErrors,
    tooMany,
    notes,
    overwritePictures,
    applyDisabled,
    textEntries,
    exportFileName,
    handleStartChange,
    handleStartCommit,
    handleTitleChange,
    handleUrlChange,
    handleAdd,
    handleRemove,
    handleImport,
    setOverwritePictures,
    handleApply,
  };
};
