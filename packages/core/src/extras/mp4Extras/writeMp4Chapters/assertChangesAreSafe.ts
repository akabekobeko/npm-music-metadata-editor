import { createMmeError } from "../../../errors/mmeError.js";
import type { ByteChange } from "../../../formats/mp4/chunkOffset/types.js";
import type { Mp4Track } from "../readQuickTimeChapters/types.js";
import { listChunkRanges } from "./listChunkRanges.js";

/** Arguments for {@link assertChangesAreSafe}. */
type Args = {
  /** Whole-file bytes (where atom offsets point). */
  readonly source: Uint8Array;
  /** Ranges inside `mdat` about to be removed, replaced or inserted at. */
  readonly changes: readonly Pick<ByteChange, "offset" | "oldLength">[];
  /** Tracks that stay in the file. */
  readonly remaining: readonly Mp4Track[];
};

/**
 * Reject a chapter rewrite whose changes inside `mdat` would damage data that
 * stays in the file.
 *
 * The ranges come from the sample tables of the chapter tracks, which a
 * broken or crafted file can point anywhere: at each other, or into the audio.
 * Removing such a range would delete audio and leave chunk offsets pointing
 * at the wrong bytes, with nothing telling the caller. Two things are checked:
 *
 * - no two ranges overlap;
 * - no chunk of a remaining track overlaps a range being removed or replaced,
 *   and no insertion point falls inside such a chunk.
 *
 * A chunk whose size cannot be worked out is taken to reach to the end of
 * the file: nothing at or behind its first byte may be removed, and nothing
 * inserted behind it. An unsafe rewrite is refused rather than risked.
 *
 * @throws {@link MmeError} (`unsupported-feature`) when a check fails.
 */
export const assertChangesAreSafe = ({ source, changes, remaining }: Args): void => {
  const sorted = changes.toSorted((a, b) => a.offset - b.offset || a.oldLength - b.oldLength);
  const overlapping = sorted.some((change, index) => {
    const previous = sorted[index - 1];
    return previous !== undefined && change.offset < previous.offset + previous.oldLength;
  });
  if (overlapping) {
    throw createMmeError({
      code: "unsupported-feature",
      message: "cannot rewrite MP4 chapters: the existing chapter tracks share sample data",
    });
  }

  for (const track of remaining) {
    const chunks = track.stbl === undefined ? [] : listChunkRanges(source, track.stbl);
    for (const chunk of chunks) {
      if (sorted.some((change) => touches(chunk, change))) {
        throw createMmeError({
          code: "unsupported-feature",
          message:
            "cannot rewrite MP4 chapters: the existing chapter samples overlap the data of another track",
        });
      }
    }
  }
};

/**
 * Tell whether a change would remove, replace or split bytes of a chunk.
 *
 * @param chunk - Where the chunk lies.
 * @param change - The range being changed; `oldLength` 0 is an insertion.
 * @returns `true` when the chunk does not survive the change intact.
 */
const touches = (
  chunk: { offset: number; size?: number },
  change: Pick<ByteChange, "offset" | "oldLength">,
): boolean => {
  const chunkEnd = chunk.offset + (chunk.size ?? Number.POSITIVE_INFINITY);
  return change.oldLength === 0
    ? chunk.offset < change.offset && change.offset < chunkEnd
    : chunk.offset < change.offset + change.oldLength && chunkEnd > change.offset;
};
