/**
 * One row of the Chapters dialog: the text the user is editing.
 *
 * Values stay strings (never `undefined`) so the inputs bind to them without
 * nullish guards. `buildChaptersFromDraft` turns the rows back into
 * `ChapterInfo` values.
 */
export type ChapterDraftRow = {
  /** Stable key for React; not the chapter `id`. */
  readonly key: string;
  /** `id` of the chapter this row was loaded from, when any. */
  readonly sourceId?: string;
  /** Raw text of the start-time cell. */
  readonly start: string;
  /** Chapter title; empty when the chapter has none. */
  readonly title: string;
  /** Chapter URL; empty when the chapter has none. */
  readonly url: string;
};

/** One chapter read from timed text: a start time and a title. */
export type ChapterTextEntry = {
  /** Start time in milliseconds. */
  readonly startMs: number;
  /** Title; empty when the line has only a time. */
  readonly title: string;
};

/** Result of parsing a timed-text document. */
export type ParsedChaptersText =
  | {
      /** The document was read in full. */
      readonly ok: true;
      /** Chapters, in the order of the lines. */
      readonly entries: readonly ChapterTextEntry[];
    }
  | {
      /** A line does not start with a time. */
      readonly ok: false;
      /** 1-based number of the first such line. */
      readonly line: number;
    };

/** Why a row of the Chapters dialog cannot be applied. */
export type ChapterRowError =
  /** The start time cannot be read. */
  | "invalidStart"
  /** Another row has the same start time. */
  | "duplicateStart"
  /** The start time is at or past the end of the track. */
  | "beyondDuration";

/** Result of validating the rows of the Chapters dialog. */
export type ChapterDraftValidation = {
  /** `true` when the rows can be applied. */
  readonly ok: boolean;
  /** Errors keyed by row `key`; rows without an error are absent. */
  readonly rowErrors: ReadonlyMap<string, ChapterRowError>;
  /** Whether there are more rows than the dialog accepts. */
  readonly tooMany: boolean;
};

/**
 * What the Chapters dialog needs to know about the track's format, taken from
 * the format-support matrix.
 */
export type ChapterDialogSupport = {
  /** Display name of the format (e.g. `M4A`). */
  readonly formatName: string;
  /** Whether the format keeps a chapter's URL. */
  readonly urlEditable: boolean;
  /** Maximum chapter count, when the format has one. */
  readonly maxChapters?: number;
  /** A copy of the chapter list with its own, lower limit, when the format writes one. */
  readonly cappedCopy?: {
    /** Name of the copy, for messages. */
    readonly name: string;
    /** Maximum number of chapters the copy holds. */
    readonly maxCount: number;
  };
  /** Whether the first chapter is read back as starting at zero. */
  readonly firstChapterStartsAtZero: boolean;
};

/** Something applying the rows will not keep; shown under the table. */
export type ChapterNote =
  /** More chapters than the format stores. */
  | { readonly kind: "maxChapters"; readonly maxCount: number }
  /** More chapters than one copy of the list stores. */
  | { readonly kind: "cappedCopy"; readonly name: string; readonly maxCount: number }
  /** The first chapter does not start at zero, but will be read back so. */
  | { readonly kind: "firstNotAtZero" }
  /** The track's chapter hierarchy is replaced by the flat list. */
  | { readonly kind: "hierarchyLost" };
