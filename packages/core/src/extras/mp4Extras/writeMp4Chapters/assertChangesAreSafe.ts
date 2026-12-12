import { createMmeError } from "../../../errors/mmeError.js";
import { findAllAtoms } from "../../../formats/mp4/atom/findAllAtoms.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import type { ByteChange } from "../../../formats/mp4/chunkOffset/types.js";
import type { Mp4Track } from "../readQuickTimeChapters/types.js";
import { listChunkRanges } from "./listChunkRanges.js";

/** Arguments for {@link assertChangesAreSafe}. */
type Args = {
  /** Whole-file bytes (where atom offsets point). */
  readonly source: Uint8Array;
  /** Top-level atoms of the file. */
  readonly tree: readonly Atom[];
  /** Ranges inside `mdat` about to be removed, replaced or inserted at. */
  readonly changes: readonly Pick<ByteChange, "offset" | "oldLength">[];
  /** Tracks that stay in the file. */
  readonly remaining: readonly Mp4Track[];
  /** Tracks that are removed from the file. */
  readonly removed: readonly Mp4Track[];
};

/**
 * Reject a chapter rewrite whose changes inside `mdat` would damage data that
 * stays in the file.
 *
 * The ranges come from the sample tables of the chapter tracks, which a
 * broken or crafted file can point anywhere: at each other, or into the audio.
 * Removing such a range would delete audio and leave chunk offsets pointing
 * at the wrong bytes, with nothing telling the caller. Three things are checked:
 *
 * - no two ranges overlap;
 * - the only chunk offset tables (`stco` / `co64`) in the file are those in
 *   the `stbl` each track is read from, one per remaining track, and a
 *   remaining track that has samples has one;
 * - no chunk of a remaining track overlaps a range being removed or replaced,
 *   and no insertion point falls inside such a chunk.
 *
 * The second check keeps the third honest: the chunks are listed from that
 * one table only. A table anywhere else — a `stco` next to a `co64`, a second
 * `mdia` / `minf` / `stbl`, a table in `moov` next to the tracks, under
 * `udta`, in a second `moov`, at the top level or nested in a chapter track
 * that is removed — could hold the real
 * offsets of a track whose data this check then does not see.
 *
 * A chunk whose size cannot be worked out is taken to reach to the end of
 * the file: nothing at or behind its first byte may be removed, and nothing
 * inserted behind it. An unsafe rewrite is refused rather than risked.
 *
 * @throws {@link MmeError} (`unsupported-feature`) when a check fails.
 */
export const assertChangesAreSafe = ({ source, tree, changes, remaining, removed }: Args): void => {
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

  if (sorted.length === 0) {
    return;
  }

  assertChunkOffsetTablesAreKnown({ source, tree, remaining, removed });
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
 * Reject a file whose chunk offset tables are not exactly the ones the
 * overlap check reads.
 *
 * @throws {@link MmeError} (`unsupported-feature`) when a table lies anywhere
 *   but in the `stbl` of its track, a track has two, or a track with samples
 *   has none.
 */
const assertChunkOffsetTablesAreKnown = ({
  source,
  tree,
  remaining,
  removed,
}: Pick<Args, "source" | "tree" | "remaining" | "removed">): void => {
  // Of a removed track only the tables in its own `stbl` are known: a second
  // `mdia` or a nested `trak` inside it could carry the offsets of data that
  // a player still takes for audio.
  const known = new Set(
    removed.flatMap((track) =>
      (track.stbl?.children ?? []).filter(isChunkOffsetTable).map((atom) => atom.offset),
    ),
  );
  for (const track of remaining) {
    const own = (track.stbl?.children ?? []).filter(isChunkOffsetTable);
    if (own.length > 1 || (own.length === 0 && hasSamples(source, track))) {
      throw createMmeError({
        code: "unsupported-feature",
        message:
          own.length > 1
            ? "cannot rewrite MP4 chapters: a track has more than one chunk offset table (stco / co64)"
            : "cannot rewrite MP4 chapters: a track has samples but no chunk offset table (stco / co64)",
      });
    }

    for (const atom of own) {
      known.add(atom.offset);
    }
  }

  if (allChunkOffsetTables(tree).some((atom) => !known.has(atom.offset))) {
    throw createMmeError({
      code: "unsupported-feature",
      message:
        "cannot rewrite MP4 chapters: a chunk offset table (stco / co64) lies outside the sample table of a track",
    });
  }
};

/**
 * Tell whether an atom is a chunk offset table.
 *
 * @param atom - Any atom.
 * @returns `true` for `stco` and `co64`.
 */
const isChunkOffsetTable = (atom: Atom): boolean => atom.type === "stco" || atom.type === "co64";

/**
 * Every chunk offset table reachable from the given atoms.
 *
 * @param roots - Atoms to walk.
 * @returns The `stco` and `co64` atoms at any depth.
 */
const allChunkOffsetTables = (roots: readonly Atom[]): readonly Atom[] => [
  ...findAllAtoms(roots, "stco"),
  ...findAllAtoms(roots, "co64"),
];

/**
 * Tell whether the sample table of a track declares any sample.
 *
 * `stsz` and `stz2` both hold the sample count as a u32 at payload offset 8.
 *
 * @param source - Whole-file bytes.
 * @param track - A track that stays in the file.
 * @returns `true` when a sample count above zero can be read.
 */
const hasSamples = (source: Uint8Array, track: Mp4Track): boolean => {
  const sizes = (track.stbl?.children ?? []).find(
    (atom) => atom.type === "stsz" || atom.type === "stz2",
  );
  if (sizes === undefined || sizes.payloadSize < 12) {
    return false;
  }

  const view = new DataView(source.buffer, source.byteOffset, source.byteLength);
  return view.getUint32(sizes.payloadOffset + 8) > 0;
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
