import { createMmeError, isMmeError } from "../errors/mmeError.js";
import { checkChapters } from "../extras/chapter/checkChapters.js";
import { type FormatRegistration, getRegistration } from "../formats/registry.js";
import type { ChapterInfo, WriteOptions } from "../types.js";
import { loadInput } from "./loadInput.js";
import { resolveFormat } from "./resolveFormat.js";

/**
 * Write metadata back to an audio file.
 *
 * @param input - File path (`string`) or in-memory bytes (`Uint8Array`).
 * @param options - Tag fields to write plus optional writer hints (e.g. force a
 *   specific format). The `tag` property is required.
 * @returns The rebuilt file bytes. Callers are responsible for persisting them.
 * @throws {@link MmeError} (`unsupported-format`) when the format cannot be
 *   detected, or when no writer is registered for the detected format.
 *   (`invalid-tag`) when `options.chapters` holds a non-finite or negative
 *   time, or an `endMs` before its `startMs`; the writer is not invoked.
 *   Chapters equal to the ones the file already reads as are exempt where the
 *   writer keeps them untouched (ID3v2: MP3 / WAV / AIFF), so a file whose
 *   own chapters break these rules can still be saved.
 *   Writer errors thrown as plain `Error` are wrapped into an `MmeError`
 *   (`invalid-tag`) with the original attached as `cause`.
 */
export const writeMetadata = async (
  input: string | Uint8Array,
  options: WriteOptions,
): Promise<Uint8Array> => {
  const { bytes, filePath } = await loadInput(input);
  const format = resolveFormat({ bytes, filePath, override: options.format });
  const registration = getRegistration(format);
  if (registration?.write === undefined) {
    throw createMmeError({
      code: "unsupported-format",
      message: `no writer registered for "${format}"`,
    });
  }

  try {
    // Shared by every format, so it runs ahead of the format writer.
    if (options.chapters !== undefined) {
      checkRequestedChapters({ registration, bytes, chapters: options.chapters });
    }

    return await registration.write(bytes, options);
  } catch (error) {
    if (isMmeError(error)) {
      throw error;
    }

    throw createMmeError({
      code: "invalid-tag",
      message: `failed to write "${format}" metadata: ${(error as Error).message ?? String(error)}`,
      cause: error,
    });
  }
};

/** Arguments for {@link checkRequestedChapters}. */
type CheckArgs = {
  /** Registration of the format being written. */
  readonly registration: FormatRegistration;
  /** Original file bytes. */
  readonly bytes: Uint8Array;
  /** Chapters handed to `writeMetadata`. */
  readonly chapters: readonly ChapterInfo[];
};

/**
 * Validate the chapters handed to `writeMetadata`, letting through the ones
 * the writer is going to keep as they are.
 *
 * A loaded track hands the chapters of its file back on every save. When the
 * file itself holds a chapter that fails validation (an ID3v2 `CHAP` ending
 * before it starts, say), rejecting it would make the file impossible to
 * edit at all, although the writer would not write any of those values: it
 * keeps the existing frames. The format is only asked once validation has
 * failed, so valid input costs nothing extra.
 *
 * @throws {@link MmeError} (`invalid-tag`) when `chapters` fail validation
 *   and the writer would write them.
 */
const checkRequestedChapters = ({ registration, bytes, chapters }: CheckArgs): void => {
  try {
    checkChapters(chapters);
  } catch (error) {
    if (registration.keepsChapters?.(bytes, chapters) !== true) {
      throw error;
    }
  }
};
