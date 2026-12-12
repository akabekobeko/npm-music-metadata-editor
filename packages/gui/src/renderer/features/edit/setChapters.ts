import type { ChapterInfo } from "@mme/ipc";
import type { TrackRow } from "../tracks/types.js";
import { areChaptersEqual } from "./areChaptersEqual.js";
import { isTrackDirty } from "./isTrackDirty.js";

type Args = {
  /** Row whose chapters are being replaced. */
  readonly row: TrackRow;
  /** Replacement chapter list. */
  readonly chapters: readonly ChapterInfo[];
  /** Whether the user allowed the file's chapter pictures to be removed. */
  readonly overwriteChapterPictures: boolean;
};

/**
 * Return a copy of `row` whose `track.chapters` is replaced wholesale.
 *
 * The permission to remove chapter pictures is recorded on the row only when
 * it was given and the chapters now differ from the origin: without a chapter
 * change nothing is written, so there is nothing to permit. Applying the
 * origin's chapters again therefore clears an earlier permission.
 *
 * @returns A new {@link TrackRow}; the input is not mutated.
 */
export const setChapters = ({ row, chapters, overwriteChapterPictures }: Args): TrackRow => {
  const { overwriteChapterPictures: _previous, ...rest } = row;
  const nextTrack = { ...row.track, chapters };
  const permitted = overwriteChapterPictures && !areChaptersEqual(chapters, row.origin.chapters);

  return {
    ...rest,
    track: nextTrack,
    dirty: isTrackDirty(nextTrack, row.origin),
    ...(permitted ? { overwriteChapterPictures: true as const } : {}),
  };
};
