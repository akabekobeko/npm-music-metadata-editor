import { createMmeError } from "../../../errors/mmeError.js";
import { concat } from "./concat.js";
import type { ByteEdit } from "./types.js";

/**
 * Produce a copy of the file with a set of ranges replaced.
 *
 * Everything outside the edited ranges is carried over byte for byte,
 * including whatever follows the last atom.
 *
 * @param source - Original file bytes.
 * @param edits - Ranges to replace, in any order. Edits that share an offset
 *   are applied in the order given, insertions first.
 * @returns The rewritten file bytes.
 * @throws {@link MmeError} (`unsupported-feature`) when two edits overlap or
 *   one reaches past the end of the file — the sign of a file whose chapter
 *   samples sit where they cannot be replaced independently.
 */
export const applyEdits = (source: Uint8Array, edits: readonly ByteEdit[]): Uint8Array => {
  const sorted = edits.toSorted((a, b) => a.offset - b.offset || a.oldLength - b.oldLength);
  const parts: Uint8Array[] = [];
  let pos = 0;
  for (const { offset, oldLength, bytes } of sorted) {
    if (offset < pos || offset + oldLength > source.length) {
      throw createMmeError({
        code: "unsupported-feature",
        message: `cannot rewrite the MP4 file: the range at offset ${offset} (${oldLength} bytes) overlaps another change or runs past the end of the file`,
      });
    }

    parts.push(source.subarray(pos, offset), bytes);
    pos = offset + oldLength;
  }

  parts.push(source.subarray(pos));
  return concat(parts);
};
