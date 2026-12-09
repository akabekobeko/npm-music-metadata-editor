import type { ByteChange } from "./types.js";

/**
 * Build the `(oldOffset) → newOffset` function for a rewrite that inserts,
 * deletes or replaces any number of ranges of the file.
 *
 * - An offset at or past the end of a changed range moves by that range's
 *   size difference. An insertion (`oldLength: 0`) therefore pushes the byte
 *   it was inserted in front of.
 * - An offset in front of every changed range is unchanged.
 * - An offset inside a replaced range keeps its distance from the start of
 *   the range, clamped to the replacement's length. Nothing a writer keeps
 *   should point there; the rule only makes the function total.
 *
 * Pair with `rewriteChunkOffsetAtom` (sibling file) to apply the remap to a
 * concrete `stco` / `co64` atom.
 *
 * @param changes - Changed ranges of the original file, in any order. They
 *   must not overlap.
 * @returns A pure function that maps original offsets to post-rewrite ones.
 */
export const buildOffsetRemap = (
  changes: readonly ByteChange[],
): ((oldOffset: number) => number) => {
  // An insertion sorts ahead of a replacement that starts at the same offset.
  const sorted = changes.toSorted((a, b) => a.offset - b.offset || a.oldLength - b.oldLength);
  return (oldOffset: number): number => {
    let shift = 0;
    for (const { offset, oldLength, newLength } of sorted) {
      if (oldOffset >= offset + oldLength) {
        shift += newLength - oldLength;
        continue;
      }

      if (oldOffset > offset) {
        return offset + shift + Math.min(oldOffset - offset, newLength);
      }

      break;
    }

    return oldOffset + shift;
  };
};
