import type { ChapterInfo } from "@mme/ipc";
import { parseTimeInput } from "../lyrics/parseTimeInput.js";
import { flattenChapters } from "./flattenChapters.js";
import type { ChapterDraftRow } from "./types.js";

/** Arguments for {@link buildChaptersFromDraft}. */
type Args = {
  /** Rows of the dialog. Rows whose start cannot be read are left out. */
  readonly rows: readonly ChapterDraftRow[];
  /** Chapters the rows were loaded from. */
  readonly origin: readonly ChapterInfo[];
  /** Track duration in milliseconds; closes the last chapter when known. */
  readonly durationMs?: number;
};

/** A row with its start time read, next to the chapter it came from. */
type Entry = {
  /** The row. */
  readonly row: ChapterDraftRow;
  /** Start time in milliseconds. */
  readonly startMs: number;
  /** Chapter the row was loaded from, when it still exists in `origin`. */
  readonly source: ChapterInfo | undefined;
};

/**
 * Report whether a row still starts where its source chapter does.
 *
 * @param entry - Entry to inspect; `undefined` stands for "no neighbour".
 * @returns `true` for a missing neighbour or an entry whose start is unchanged.
 */
const isUnmoved = (entry: Entry | undefined): boolean =>
  entry === undefined || (entry.source !== undefined && entry.source.startMs === entry.startMs);

/**
 * Turn the rows of the Chapters dialog back into a flat chapter list.
 *
 * Follows the rules of core's `normalizeChapters` — sort by start time, close
 * each chapter at the next one (the last at `durationMs`, or at its own start
 * when that is unknown or not later), number missing ids `chp<n>` past the
 * ids in use — with two additions for rows that came from a chapter:
 *
 * - The row keeps that chapter's `id` and `picture`. The dialog does not edit
 *   pictures, and an ID3v2 chapter picture must survive a title edit.
 * - The row keeps that chapter's `endMs` while nothing that decides it has
 *   changed: the row and both neighbours start where they did, and the next
 *   row is still the chapter that followed it. Otherwise `endMs` is filled in
 *   again. This keeps gaps between ID3v2 chapters and makes an untouched list
 *   equal to its origin.
 *
 * An empty title or URL is left out of the chapter.
 *
 * @returns Chapters ready to store in the track, without `subChapters`.
 */
export const buildChaptersFromDraft = ({ rows, origin, durationMs }: Args): ChapterInfo[] => {
  const sources = flattenChapters(origin).toSorted((a, b) => a.startMs - b.startMs);
  const sourceById = new Map(sources.map((chapter) => [chapter.id, chapter]));
  const followerOf = new Map(sources.map((chapter, index) => [chapter.id, sources[index + 1]?.id]));

  const entries = rows
    .flatMap((row): Entry[] => {
      const startMs = parseTimeInput(row.start);
      const source = row.sourceId === undefined ? undefined : sourceById.get(row.sourceId);
      return startMs === null ? [] : [{ row, startMs, source }];
    })
    .toSorted((a, b) => a.startMs - b.startMs);

  const usedIds = new Set(entries.flatMap((entry) => (entry.source ? [entry.source.id] : [])));
  let lastNumber = 0;
  const nextId = (): string => {
    do {
      lastNumber += 1;
    } while (usedIds.has(`chp${lastNumber}`));

    return `chp${lastNumber}`;
  };

  return entries.map((entry, index): ChapterInfo => {
    const { row, startMs, source } = entry;
    const previous = entries[index - 1];
    const next = entries[index + 1];
    const keepsEnd =
      source !== undefined &&
      isUnmoved(entry) &&
      isUnmoved(previous) &&
      isUnmoved(next) &&
      followerOf.get(source.id) === next?.source?.id;
    const closingMs = durationMs !== undefined && durationMs > startMs ? durationMs : startMs;

    return {
      id: source?.id ?? nextId(),
      startMs,
      endMs: keepsEnd ? source.endMs : (next?.startMs ?? closingMs),
      ...(row.title === "" ? {} : { title: row.title }),
      ...(row.url === "" ? {} : { url: row.url }),
      ...(source?.picture === undefined ? {} : { picture: source.picture }),
    };
  });
};
