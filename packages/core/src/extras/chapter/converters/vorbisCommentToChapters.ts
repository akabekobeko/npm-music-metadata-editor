import type { VorbisCommentEntry } from "../../../tags/vorbisComment/types.js";
import type { ChapterInfo, Warning } from "../../../types.js";
import { CHAPTER_KEY_PATTERN } from "../../vorbisCommentExtras/constants.js";
import { type ChapterDraft, normalizeChapters } from "../normalizeChapters.js";
import { parseChapterTimecode } from "./parseChapterTimecode.js";

/** `Warning.code` attached when a chapter's start time cannot be parsed. */
export const BAD_CHAPTER_TIME_WARNING_CODE = "vorbis-comment-bad-chapter-time";

/** Longest slice of an unparseable value quoted in a warning message. */
const MAX_QUOTED_VALUE_LENGTH = 32;

/** Arguments for {@link vorbisCommentToChapters}. */
type Args = {
  /** Vorbis Comment entries, in file order. */
  readonly comments: readonly VorbisCommentEntry[];
  /** Track duration in milliseconds; closes the last chapter when known. */
  readonly durationMs?: number;
};

/** Result of {@link vorbisCommentToChapters}. */
type Result = {
  /** Chapters in `startMs` order. */
  readonly chapters: ChapterInfo[];
  /** One warning per chapter dropped for an unparseable start time. */
  readonly warnings: Warning[];
};

/** Fields collected for one chapter number while scanning the entries. */
type Slot = {
  /** Chapter number as an integer (`CHAPTER1` and `CHAPTER001` are both 1). */
  readonly number: number;
  /** Digits of the first `CHAPTER<n>` key, as written — becomes the chapter `id`. */
  digits?: string;
  /** Value of the first `CHAPTER<n>` entry. */
  time?: string;
  /** Value of the first `CHAPTER<n>NAME` entry. */
  title?: string;
  /** Value of the first `CHAPTER<n>URL` entry. */
  url?: string;
};

/**
 * Assemble chapters from `CHAPTER<n>` / `CHAPTER<n>NAME` / `CHAPTER<n>URL`
 * Vorbis Comment entries (FLAC, Ogg Vorbis and Opus share them).
 *
 * - Keys are matched case-insensitively; the first value of a repeated key wins.
 * - A number without a start time (`NAME` only) is dropped silently; one whose
 *   start time cannot be parsed is dropped with a warning.
 * - Chapters are ordered by `startMs`, then by number.
 * - `endMs` is the next chapter's `startMs`; the last one ends at `durationMs`
 *   (or at its own `startMs` when that is unknown or not later).
 * - `id` is the number as written in the key (`"001"` for `CHAPTER001`).
 * - An empty `NAME` / `URL` is omitted.
 *
 * @returns The chapters plus the warnings raised while reading them. Never throws.
 */
export const vorbisCommentToChapters = ({ comments, durationMs }: Args): Result => {
  const warnings: Warning[] = [];
  const drafts: ChapterDraft[] = [];
  // Number order first: the stable sort in `normalizeChapters` then keeps it
  // for chapters sharing a start time.
  for (const slot of collectSlots(comments).toSorted((a, b) => a.number - b.number)) {
    if (slot.time === undefined || slot.digits === undefined) {
      continue;
    }

    const startMs = parseChapterTimecode(slot.time);
    if (startMs === undefined) {
      const quoted = JSON.stringify(slot.time.slice(0, MAX_QUOTED_VALUE_LENGTH));
      warnings.push({
        severity: "warn",
        code: BAD_CHAPTER_TIME_WARNING_CODE,
        message: `CHAPTER${slot.digits}: skipped, cannot parse start time ${quoted}`,
      });
      continue;
    }

    drafts.push({
      id: slot.digits,
      startMs,
      ...(slot.title === undefined || slot.title === "" ? {} : { title: slot.title }),
      ...(slot.url === undefined || slot.url === "" ? {} : { url: slot.url }),
    });
  }

  return { chapters: normalizeChapters({ chapters: drafts, durationMs }), warnings };
};

/**
 * Group the chapter entries by chapter number, keeping the first value of
 * each field.
 *
 * @param comments - Vorbis Comment entries, in file order.
 * @returns One slot per chapter number seen (at most 1,000: three digits).
 */
const collectSlots = (comments: readonly VorbisCommentEntry[]): Slot[] => {
  const slots = new Map<number, Slot>();
  for (const { key, value } of comments) {
    const match = CHAPTER_KEY_PATTERN.exec(key);
    const digits = match?.[1];
    if (match === null || digits === undefined) {
      continue;
    }

    const number = Number(digits);
    const slot = slots.get(number) ?? { number };
    slots.set(number, slot);

    const suffix = match[2]?.toUpperCase();
    if (suffix === "NAME") {
      slot.title ??= value;
    } else if (suffix === "URL") {
      slot.url ??= value;
    } else if (slot.time === undefined) {
      slot.time = value;
      slot.digits = digits;
    }
  }

  return [...slots.values()];
};
