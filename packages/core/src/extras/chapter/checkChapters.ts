import { createMmeError } from "../../errors/mmeError.js";
import type { ChapterInfo } from "../../types.js";

/**
 * Validate the chapter times handed to a writer, regardless of the target format.
 *
 * Every chapter (including nested `subChapters`) must have a finite,
 * non-negative `startMs` / `endMs` and `endMs >= startMs`. Ordering, duplicate
 * ids, chapter counts and title lengths are intentionally not checked here —
 * each format writer absorbs those.
 *
 * @param chapters - Chapters about to be written.
 * @throws {@link MmeError} (`invalid-tag`) on the first violation.
 */
export const checkChapters = (chapters: readonly ChapterInfo[]): void => {
  for (const { id, startMs, endMs, subChapters } of chapters) {
    if (!isValidTime(startMs) || !isValidTime(endMs)) {
      throw createMmeError({
        code: "invalid-tag",
        message: `chapter "${id}": startMs / endMs must be finite numbers >= 0 (got startMs=${startMs}, endMs=${endMs})`,
      });
    }

    if (endMs < startMs) {
      throw createMmeError({
        code: "invalid-tag",
        message: `chapter "${id}": endMs (${endMs}) must not be less than startMs (${startMs})`,
      });
    }

    if (subChapters !== undefined) {
      checkChapters(subChapters);
    }
  }
};

/**
 * Report whether a value is usable as a chapter time.
 *
 * Accepts `unknown` because untyped callers (plain JavaScript, parsed JSON)
 * can hand over non-numbers despite the declared type.
 *
 * @param value - Candidate `startMs` / `endMs`.
 * @returns `true` when `value` is a finite number that is zero or positive.
 */
const isValidTime = (value: unknown): boolean =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;
