import type { Atom } from "../atom/types.js";
import { buildOffsetRemap } from "../chunkOffset/buildOffsetRemap.js";
import { applyEdits } from "./applyEdits.js";
import type { ByteEdit } from "./types.js";

/** What the `moov` builder is told about the finished file. */
export type MoovLayout = {
  /** Maps an offset in the original file to its place in the finished one. */
  readonly remap: (oldOffset: number) => number;
  /** Offset of the chapter title samples in the finished file; 0 when none are written. */
  readonly chapterChunkOffset: number;
};

/** Arguments for {@link assembleFile}. */
type Args = {
  /** Original file bytes. */
  readonly source: Uint8Array;
  /** The original `moov` atom. */
  readonly moov: Atom;
  /** Changes outside `moov` (chapter samples and `mdat` sizes). */
  readonly dataEdits: readonly ByteEdit[];
  /** Where the chapter title samples go, in terms of the original file. */
  readonly samples?: {
    readonly offset: number;
    readonly oldLength: number;
    readonly newLength: number;
  };
  /** Builds the new `moov` for a given layout. Its length may depend only on `chapterChunkOffset`. */
  readonly buildMoov: (layout: MoovLayout) => Uint8Array;
};

/** Identity remap, used to measure the new `moov` before the layout is known. */
const UNCHANGED = (offset: number): number => offset;

/**
 * Put the finished file together: the new `moov` in place of the old one,
 * plus the edits outside it.
 *
 * The chunk offsets inside `moov` depend on where everything ends up, which
 * depends on the size of `moov` itself. So `moov` is built once to measure
 * it, and again with the real offsets. Its size can only change between the
 * two when the chapter chunk offset crosses 4 GiB and needs a wider table;
 * the loop then goes round once more.
 *
 * @returns The finished file bytes.
 * @throws {@link MmeError} from `applyEdits` when the edits overlap.
 */
export const assembleFile = ({ source, moov, dataEdits, samples, buildMoov }: Args): Uint8Array => {
  let newMoov = buildMoov({ remap: UNCHANGED, chapterChunkOffset: 0 });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const edits = [{ offset: moov.offset, oldLength: moov.size, bytes: newMoov }, ...dataEdits];
    const remap = buildOffsetRemap(
      edits.map(({ offset, oldLength, bytes }) => ({ offset, oldLength, newLength: bytes.length })),
    );
    // The end of the replaced range maps to the end of the new samples.
    const chapterChunkOffset =
      samples === undefined ? 0 : remap(samples.offset + samples.oldLength) - samples.newLength;
    const placed = buildMoov({ remap, chapterChunkOffset });
    if (placed.length === newMoov.length) {
      return applyEdits(source, [{ ...(edits[0] as ByteEdit), bytes: placed }, ...dataEdits]);
    }

    newMoov = placed;
  }

  throw new Error("writeMp4: the size of the rebuilt moov atom did not settle");
};
