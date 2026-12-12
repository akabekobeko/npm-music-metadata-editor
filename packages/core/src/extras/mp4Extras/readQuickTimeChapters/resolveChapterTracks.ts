import { isChapterPictureTrack } from "./isChapterPictureTrack.js";
import type { ChapterTracks, Mp4Track } from "./types.js";

/**
 * Find the tracks that make up the QuickTime chapters of a file.
 *
 * - The first track with a `tref` / `chap` reference decides the ID list.
 * - The first listed ID whose track has the `text` handler is the title track.
 * - Every listed track of still images (`jpeg`, `png `) is a chapter picture
 *   track (see {@link isChapterPictureTrack}).
 *
 * An ID is resolved against all tracks, so the referenced track may sit
 * before or after the referring one. An ID no track carries is ignored.
 *
 * @param tracks - All tracks of the file, from `collectTracks`.
 * @returns The chapter tracks, or `undefined` when no track references any.
 */
export const resolveChapterTracks = (tracks: readonly Mp4Track[]): ChapterTracks | undefined => {
  const referrer = tracks.find((track) => track.chapterTrackIds.length > 0);
  if (referrer === undefined) {
    return undefined;
  }

  const referenced = [...new Set(referrer.chapterTrackIds)]
    .map((id) => tracks.find((track) => track.trackId === id))
    .filter((track) => track !== undefined);
  const titleTrack = referenced.find((track) => track.handlerType === "text");
  return {
    referrer,
    pictureTracks: referenced.filter(isChapterPictureTrack),
    ...(titleTrack === undefined ? {} : { titleTrack }),
  };
};
