import type { ChapterInfo } from "@akabeko/music-metadata-editor";
import { CommanderError } from "commander";
import type { ChapterInput } from "./types.js";

/**
 * Build a commander usage error so the bin layer maps it to exit code `2`.
 *
 * @param message - User-facing error message.
 * @returns The error to throw.
 */
const usageError = (message: string): CommanderError =>
  new CommanderError(2, "mme.usageError", message);

/**
 * Report whether a value is a finite number.
 *
 * @param value - Candidate value from untyped input.
 * @returns `true` for a finite number.
 */
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** Arguments for {@link checkChapter}. */
type CheckArgs = {
  /** The chapter to check. Parsed JSON, so fields may have any type. */
  readonly chapter: ChapterInput;
  /** Path label (`chapters[N]`) for error messages. */
  readonly where: string;
  /** When `true`, `id` and `endMs` must be present (nested chapters). */
  readonly complete: boolean;
  /** Ids seen so far across the whole tree; updated in place. */
  readonly seenIds: Set<string>;
};

/**
 * Validate one chapter and, recursively, its `subChapters`.
 *
 * Nested chapters are written as given, without normalization, so they must
 * carry `id` and `endMs`.
 */
const checkChapter = ({ chapter, where, complete, seenIds }: CheckArgs): void => {
  const { id, startMs, endMs, title, url, subChapters } = chapter as Record<string, unknown>;

  if (!isFiniteNumber(startMs) || startMs < 0) {
    throw usageError(`${where}: "startMs" must be a finite number >= 0`);
  }

  if (id !== undefined || complete) {
    if (typeof id !== "string" || id === "") {
      throw usageError(`${where}: "id" must be a non-empty string`);
    }

    if (seenIds.has(id)) {
      throw usageError(`${where}: duplicate "id" value "${id}"`);
    }

    seenIds.add(id);
  }

  if (endMs !== undefined || complete) {
    if (!isFiniteNumber(endMs)) {
      throw usageError(`${where}: "endMs" must be a finite number`);
    }

    if (endMs < startMs) {
      throw usageError(`${where}: "endMs" (${endMs}) must not be less than "startMs" (${startMs})`);
    }
  }

  if (title !== undefined && typeof title !== "string") {
    throw usageError(`${where}: "title" must be a string`);
  }

  if (url !== undefined && typeof url !== "string") {
    throw usageError(`${where}: "url" must be a string`);
  }

  if (subChapters === undefined) {
    return;
  }

  if (!Array.isArray(subChapters)) {
    throw usageError(`${where}: "subChapters" must be an array`);
  }

  subChapters.forEach((sub: unknown, i) => {
    const subWhere = `${where}.subChapters[${i}]`;
    if (sub === null || typeof sub !== "object" || Array.isArray(sub)) {
      throw usageError(`${subWhere} must be a JSON object`);
    }

    checkChapter({ chapter: sub as ChapterInfo, where: subWhere, complete: true, seenIds });
  });
};

/**
 * Validate a chapter list parsed from `--json` or `--text`.
 *
 * Rules enforced:
 *
 * - `startMs` is a finite number, zero or positive.
 * - `id`, when given, is a non-empty string, unique among the given ids
 *   (nested chapters included).
 * - `endMs`, when given, is finite and not before `startMs`. Equal values
 *   are accepted: core closes the last chapter at its own start when the
 *   track's duration is unknown, and `list` output must stay valid input.
 * - `title` / `url`, when given, are strings.
 * - No two top-level chapters share a `startMs`. Order is free: the list is
 *   sorted by `startMs` before it is written.
 * - Nested `subChapters` are written as given, so each needs `id` and
 *   `endMs`.
 *
 * Empty arrays are accepted — they are a valid representation of "no
 * chapters". Errors throw a {@link CommanderError} (`exitCode = 2`) so the
 * CLI surfaces a usage failure rather than a generic crash.
 *
 * @param chapters - Chapters to validate.
 * @throws {@link CommanderError} on the first violation.
 */
export const validateChapters = (chapters: readonly ChapterInput[]): void => {
  const seenIds = new Set<string>();
  const seenStarts = new Set<number>();

  chapters.forEach((chapter, i) => {
    const where = `chapters[${i}]`;
    checkChapter({ chapter, where, complete: false, seenIds });
    if (seenStarts.has(chapter.startMs)) {
      throw usageError(`${where}: duplicate "startMs" value ${chapter.startMs}`);
    }

    seenStarts.add(chapter.startMs);
  });
};
