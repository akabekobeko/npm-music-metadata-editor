import { CommanderError } from "commander";
import type { ChapterInput } from "./types.js";
import { validateChapters } from "./validateChapters.js";

/**
 * Throw a commander usage error so the bin layer maps it to exit code `2`.
 *
 * @param message - User-facing error message.
 * @returns Never; always throws.
 */
const usageError = (message: string): never => {
  throw new CommanderError(2, "mme.usageError", message);
};

/**
 * Parse the `--json` document and validate it as a chapter list.
 *
 * Performs only the structural check (a JSON array of objects); the
 * field-level and cross-chapter rules are delegated to
 * {@link validateChapters}, which throws the same {@link CommanderError}
 * flavour so the bin layer's exit-code mapping stays consistent.
 *
 * @param text - JSON document, as read from the file or stdin.
 * @returns The validated chapters. `id` and `endMs` may still be missing.
 * @throws {@link CommanderError} on JSON / shape / invariant failures.
 */
export const parseChaptersJson = (text: string): readonly ChapterInput[] => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return usageError(`--json: invalid JSON (${(error as Error).message})`);
  }

  if (!Array.isArray(parsed)) {
    return usageError("--json: expected a JSON array of chapter objects");
  }

  parsed.forEach((entry, i) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      usageError(`--json: chapters[${i}] must be a JSON object`);
    }
  });

  const chapters = parsed as readonly ChapterInput[];
  validateChapters(chapters);
  return chapters;
};
