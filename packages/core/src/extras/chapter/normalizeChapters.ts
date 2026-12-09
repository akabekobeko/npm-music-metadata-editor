import type { ChapterInfo } from "../../types.js";

/** Chapter input where `id` and `endMs` may be left for the library to fill in. */
export type ChapterDraft = Omit<ChapterInfo, "id" | "endMs" | "subChapters"> & {
  readonly id?: string;
  readonly endMs?: number;
};

/** Arguments for {@link normalizeChapters}. */
type Args = {
  /** Chapters to normalize, in any order. Not mutated. */
  readonly chapters: readonly ChapterDraft[];
  /** Track duration in milliseconds; closes the last chapter when known. */
  readonly durationMs?: number;
};

/**
 * Sort by `startMs`, fill a missing `endMs` from the next chapter (or
 * `durationMs` for the last one), and assign a unique `id` where missing.
 *
 * - Chapters sharing a `startMs` keep their input order.
 * - A given `endMs` is kept as is, so gaps between chapters survive.
 * - The last chapter ends at `durationMs`; when that is unknown or not after
 *   its `startMs`, it ends where it starts.
 * - Generated ids are `chp<n>` (1-based), skipping numbers already taken by a
 *   given `id`.
 *
 * Nothing is validated here: invalid times are rejected when the result is
 * written.
 *
 * @returns Chapters ready to pass as `WriteOptions.chapters`.
 */
export const normalizeChapters = ({ chapters, durationMs }: Args): ChapterInfo[] => {
  const sorted = chapters.toSorted((a, b) => a.startMs - b.startMs);
  const usedIds = new Set(chapters.map((chapter) => chapter.id));
  let lastNumber = 0;

  return sorted.map((draft, index) => {
    let id = draft.id;
    while (id === undefined) {
      lastNumber += 1;
      const candidate = `chp${lastNumber}`;
      id = usedIds.has(candidate) ? undefined : candidate;
    }

    const endMs =
      draft.endMs ?? sorted[index + 1]?.startMs ?? closingEndMs(draft.startMs, durationMs);
    return { ...draft, id, endMs };
  });
};

/**
 * Resolve the `endMs` of the last chapter.
 *
 * @param startMs - Start of the last chapter.
 * @param durationMs - Track duration, when known.
 * @returns `durationMs` when it lies after `startMs`; otherwise `startMs`.
 */
const closingEndMs = (startMs: number, durationMs: number | undefined): number =>
  durationMs !== undefined && durationMs > startMs ? durationMs : startMs;
