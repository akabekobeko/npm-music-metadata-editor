import type { TrackRow } from "../tracks/types.js";

/**
 * Reset a row's track to the snapshot taken at load time.
 *
 * The full origin object is reused (not a clone) because `Track` is treated as
 * immutable across the rest of the renderer; sharing the reference is safe and
 * keeps reverts observably equal to "just-loaded" state via `Object.is`.
 *
 * The chapters go back to the origin with the rest of the track, so the
 * permission to remove the file's chapter pictures is dropped as well.
 *
 * @param row - Row to revert.
 * @returns A new {@link TrackRow} whose `track` matches `origin` and `dirty`
 *   is `false`.
 */
export const revertRow = (row: TrackRow): TrackRow => {
  const { overwriteChapterPictures: _overwriteChapterPictures, ...rest } = row;
  return { ...rest, track: row.origin, dirty: false };
};
