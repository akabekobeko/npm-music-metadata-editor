import { createMmeError } from "../../../errors/mmeError.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { readSampleTable } from "../readQuickTimeChapters/readSampleTable.js";
import type { Mp4Track } from "../readQuickTimeChapters/types.js";

/** A run of bytes holding every sample of one track, and the `mdat` it lies in. */
export type SampleRange = {
  /** Absolute offset of the first sample. */
  readonly offset: number;
  /** Total size of the samples. */
  readonly length: number;
  /** The top-level `mdat` whose payload contains the range. */
  readonly mdat: Atom;
};

/** Arguments for {@link locateSampleRange}. */
type Args = {
  /** Whole-file bytes (where atom offsets point). */
  readonly source: Uint8Array;
  /** Top-level atoms of the file. */
  readonly tree: readonly Atom[];
  /** The chapter track (titles or pictures) about to be removed. */
  readonly track: Mp4Track;
  /** What the track holds, for error messages (`"title"` or `"picture"`). */
  readonly label: string;
};

/**
 * Find the bytes occupied by the samples of a chapter track, so that they can
 * be replaced or removed as one range.
 *
 * - A track whose sample table is missing, unreadable or empty has no range:
 *   the caller drops the `trak` and leaves whatever bytes it pointed at.
 * - Samples that do not follow each other directly (interleaved with audio)
 *   cannot be handled as one range and are rejected.
 * - So is a range that does not lie inside the payload of one `mdat`, since
 *   removing it would damage whatever atom it does lie in.
 *
 * Only the samples `readSampleTable` returns are covered. Beyond its cap the
 * remaining ones stay in `mdat` unreferenced, which wastes space but harms
 * nothing.
 *
 * @returns The range, or `undefined` when the track has no usable samples.
 * @throws {@link MmeError} (`unsupported-feature`) when the samples are not
 *   one contiguous run inside an `mdat`.
 */
export const locateSampleRange = ({
  source,
  tree,
  track,
  label,
}: Args): SampleRange | undefined => {
  const table = track.stbl === undefined ? undefined : readSampleTable(source, track.stbl);
  if (table === undefined || !table.ok || table.samples.length === 0) {
    return undefined;
  }

  const [first, ...rest] = table.samples;
  let end = (first?.offset ?? 0) + (first?.size ?? 0);
  for (const sample of rest) {
    if (sample.offset !== end) {
      throw createMmeError({
        code: "unsupported-feature",
        message: `cannot rewrite MP4 chapters: the existing chapter ${label} samples are not stored contiguously`,
      });
    }

    end += sample.size;
  }

  const offset = first?.offset ?? 0;
  const mdat = tree.find(
    (atom) =>
      atom.type === "mdat" &&
      atom.payloadOffset <= offset &&
      end <= atom.payloadOffset + atom.payloadSize,
  );
  if (mdat === undefined) {
    throw createMmeError({
      code: "unsupported-feature",
      message: `cannot rewrite MP4 chapters: the existing chapter ${label} samples are not inside an mdat atom`,
    });
  }

  return { offset, length: end - offset, mdat };
};
