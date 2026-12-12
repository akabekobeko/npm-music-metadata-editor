import type { Mp4Track } from "./types.js";

/**
 * Sample entry types of still images that chapter picture tracks use.
 * `"png "` carries a trailing space: sample entry types are four characters.
 */
const PICTURE_SAMPLE_ENTRY_TYPES: ReadonlySet<string> = new Set(["jpeg", "png "]);

/**
 * Tell whether a track listed by a `tref` / `chap` reference holds chapter
 * pictures: still images shown with the chapters.
 *
 * The decision goes by the type of the track's first sample entry. A listed
 * track of any other kind (a video codec, subtitles, an unreadable `stsd`)
 * is not chapter pictures; a chapter rewrite leaves such a track and its
 * `chap` reference in place.
 *
 * @param track - A track that a `chap` reference lists.
 * @returns `true` when the track holds chapter pictures.
 */
export const isChapterPictureTrack = (track: Mp4Track): boolean =>
  track.sampleEntryType !== undefined && PICTURE_SAMPLE_ENTRY_TYPES.has(track.sampleEntryType);
