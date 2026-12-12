import { Buffer } from "node:buffer";
import { createMmeError } from "../../../errors/mmeError.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import type { ChapterInfo } from "../../../types.js";
import { flattenChapters } from "../../chapter/flattenChapters.js";
import { collectTracks } from "../readQuickTimeChapters/collectTracks.js";
import { isChapterPictureTrack } from "../readQuickTimeChapters/isChapterPictureTrack.js";
import { resolveChapterTracks } from "../readQuickTimeChapters/resolveChapterTracks.js";
import type { Mp4Track } from "../readQuickTimeChapters/types.js";
import { assertChangesAreSafe } from "./assertChangesAreSafe.js";
import { buildChapterSamples } from "./buildChapterSamples.js";
import { buildMdatEdits, type MdatChange } from "./buildMdatEdits.js";
import { computeChapterDurations } from "./computeChapterDurations.js";
import { listChapterReferences } from "./listChapterReferences.js";
import { locateSampleRange } from "./locateSampleRange.js";
import { readMovieHeader } from "./readMovieHeader.js";
import { rescaleEdts } from "./rescaleEdts.js";
import type { Mp4ChapterPlan, PlannedChapterTrack } from "./types.js";

/** Largest value of the 32-bit fields of a version 0 track. */
const UINT32_MAX = 0xffff_ffff;

/** Arguments for {@link planMp4Chapters}. */
type Args = {
  /** Whole-file bytes (where atom offsets point). */
  readonly source: Uint8Array;
  /** Top-level atoms of the file. */
  readonly tree: readonly Atom[];
  /** The `moov` atom. */
  readonly moov: Atom;
  /** Chapters to write; an empty list removes the existing ones. */
  readonly chapters: readonly ChapterInfo[];
  /** Whether existing chapter pictures may be removed. */
  readonly overwriteChapterPictures: boolean;
};

/**
 * Decide how to replace the chapters of an MP4 file, and reject the write
 * when it cannot be done without damage.
 *
 * The existing QuickTime chapters are located (every title and picture track
 * that any `chap` reference lists, and the bytes of their samples) and
 * marked for removal. Title tracks are found through every `chap` box in
 * full; picture tracks through the references the reader sees, which are the
 * ones it warns about. A listed track of any other kind stays in the file and
 * keeps its reference (see `rewriteChapterReference`). When there are chapters
 * to write, their title samples take the place of the old ones, or go to the
 * front of the first `mdat` when the file had none; the new track gets the
 * lowest free `track_ID` above the remaining tracks, and the first audio
 * track is chosen to refer to it.
 *
 * Nothing is assembled here, and nothing of the Nero copy (`chpl`) is
 * decided: that one is a plain rebuild of `udta`.
 *
 * @returns The plan.
 * @throws {@link MmeError} `chapter-pictures-present` when the file has
 *   chapter pictures and removing them was not allowed; `unsupported-feature`
 *   when the existing samples are interleaved, outside `mdat` or overlap
 *   the data of another track, when the file is fragmented or has no `mdat`,
 *   track or free track ID to work with;
 *   `invalid-tag` when the chapters span more than a track can express.
 */
export const planMp4Chapters = ({
  source,
  tree,
  moov,
  chapters,
  overwriteChapterPictures,
}: Args): Mp4ChapterPlan => {
  const tracks = collectTracks(source, moov);
  const existing = resolveChapterTracks(tracks);
  // Every track any `chap` lists goes, not only the ones a reader picks:
  // whatever stayed referenced would read back as the old chapters.
  const referenced = referencedTracks(tracks);
  const pictureTracks = referenced.filter(isChapterPictureTrack);
  // Title tracks are looked for in every `chap` box and past the number of
  // IDs the reader takes: an ID that stays moves up when others leave, and a
  // title track left behind would come into the reader's view later.
  const allReferences = listChapterReferences(source, tracks);
  const titleTracks = tracks.filter(
    (track) =>
      track.handlerType === "text" &&
      track.trackId !== undefined &&
      allReferences.has(track.trackId),
  );
  if (pictureTracks.length > 0 && !overwriteChapterPictures) {
    throw createMmeError({
      code: "chapter-pictures-present",
      message:
        "the file has chapter pictures, which rewriting the chapters would remove; set overwriteChapterPictures to allow it",
    });
  }

  const titleTrack = existing?.titleTrack ?? titleTracks[0];
  const removed = [...new Set([...titleTracks, ...pictureTracks])];
  const remaining = tracks.filter((track) => !removed.includes(track));

  const leaves = flattenChapters(chapters).toSorted((a, b) => a.startMs - b.startMs);
  const samples = buildChapterSamples(leaves);
  const sampleBytes = Buffer.concat(samples);

  // The samples of one title track are replaced; all others are only removed.
  const changes: MdatChange[] = removed.flatMap((track) => {
    if (track === titleTrack) {
      return [];
    }

    const label = track.handlerType === "text" ? "title" : "picture";
    const range = locateSampleRange({ source, tree, track, label });
    return range === undefined
      ? []
      : [
          {
            offset: range.offset,
            oldLength: range.length,
            bytes: new Uint8Array(0),
            mdat: range.mdat,
          },
        ];
  });
  const titleRange =
    titleTrack === undefined
      ? undefined
      : locateSampleRange({ source, tree, track: titleTrack, label: "title" });
  const samplesAt = titleRange ?? insertionPoint(tree, leaves.length > 0);
  if (samplesAt !== undefined) {
    changes.push({
      offset: samplesAt.offset,
      oldLength: samplesAt.length,
      bytes: sampleBytes,
      mdat: samplesAt.mdat,
    });
  }

  assertChangesAreSafe({
    source,
    tree,
    changes,
    remaining,
    removed,
  });
  const dataEdits = buildMdatEdits(source, changes);
  if (dataEdits.length > 0 && tree.some((atom) => atom.type === "moof")) {
    // Fragments address their samples relative to `moof`; moving bytes inside
    // `mdat` would break them, and no chunk offset table records it.
    throw createMmeError({
      code: "unsupported-feature",
      message: "cannot write QuickTime chapters to a fragmented MP4 file",
    });
  }

  const header = readMovieHeader(source, moov);
  const maxRemainingId = maxTrackId(remaining);
  const track =
    leaves.length === 0 || samplesAt === undefined
      ? undefined
      : planTrack({
          trackId: nextFreeTrackId(maxRemainingId),
          referrer: chooseReferrer(remaining, existing?.referrer),
          durationsMs: computeChapterDurations(leaves),
          sampleSizes: samples.map((sample) => sample.length),
          movieTimescale: header.timescale,
          creationTime: header.creationTime,
          modificationTime: header.modificationTime,
          ...carryEdts(source, titleTrack),
          samples: {
            offset: samplesAt.offset,
            oldLength: samplesAt.length,
            newLength: sampleBytes.length,
          },
        });

  const nextTrackId = planNextTrackId({
    current: header.nextTrackId,
    maxBefore: maxTrackId(tracks),
    maxAfter: Math.max(maxRemainingId, track?.trackId ?? 0),
  });
  return {
    chapters: leaves,
    removedTraks: removed.map((entry) => entry.trak),
    removedTrackIds: new Set(
      removed.flatMap(({ trackId }) => (trackId === undefined ? [] : [trackId])),
    ),
    dataEdits,
    ...(track === undefined ? {} : { track }),
    ...(nextTrackId === undefined ? {} : { nextTrackId }),
  };
};

/**
 * Find where title samples go in a file that has none to replace: the front
 * of the payload of the first `mdat`.
 *
 * @param tree - Top-level atoms of the file.
 * @param needed - Whether there are samples to place at all.
 * @returns The insertion point as an empty range, or `undefined` when nothing is needed.
 * @throws {@link MmeError} (`unsupported-feature`) when samples are needed but the file has no `mdat`.
 */
const insertionPoint = (
  tree: readonly Atom[],
  needed: boolean,
): { offset: number; length: number; mdat: Atom } | undefined => {
  if (!needed) {
    return undefined;
  }

  const mdat = tree.find((atom) => atom.type === "mdat");
  if (mdat === undefined) {
    throw createMmeError({
      code: "unsupported-feature",
      message: "cannot write QuickTime chapters: the file has no mdat atom",
    });
  }

  return { offset: mdat.payloadOffset, length: 0, mdat };
};

/**
 * Largest `track_ID` among the given tracks.
 *
 * @param tracks - Tracks to look at; one without a readable ID counts as 0.
 * @returns The largest ID, or 0 when there is none.
 */
const maxTrackId = (tracks: readonly Mp4Track[]): number =>
  tracks.reduce((max, track) => Math.max(max, track.trackId ?? 0), 0);

/**
 * `track_ID` for the new chapter track: one above the largest that stays.
 *
 * @param maxRemainingId - Largest `track_ID` among the tracks that stay.
 * @returns The ID to use.
 * @throws {@link MmeError} (`unsupported-feature`) when no 32-bit ID is left above it.
 */
const nextFreeTrackId = (maxRemainingId: number): number => {
  if (maxRemainingId >= UINT32_MAX) {
    throw createMmeError({
      code: "unsupported-feature",
      message: "cannot write QuickTime chapters: no track ID is left for the chapter track",
    });
  }

  return maxRemainingId + 1;
};

/**
 * Pick the track that will refer to the chapter track: the first audio track,
 * else the track that referred to the old chapters, else the first track.
 *
 * @param remaining - Tracks that stay in the file.
 * @param previous - Track holding the existing `chap` reference, when any.
 * @returns The `trak` to carry the reference.
 * @throws {@link MmeError} (`unsupported-feature`) when no track stays in the file.
 */
const chooseReferrer = (remaining: readonly Mp4Track[], previous: Mp4Track | undefined): Atom => {
  const chosen =
    remaining.find((track) => track.handlerType === "soun") ??
    remaining.find((track) => track === previous) ??
    remaining[0];
  if (chosen === undefined) {
    throw createMmeError({
      code: "unsupported-feature",
      message: "cannot write QuickTime chapters: the file has no track to refer to them",
    });
  }

  return chosen.trak;
};

/**
 * Check that the chapter durations fit the 32-bit fields of the track.
 *
 * @param track - The track as planned.
 * @returns `track`, unchanged.
 * @throws {@link MmeError} (`invalid-tag`) when the chapters span about 49 days or more.
 */
const planTrack = (track: PlannedChapterTrack): PlannedChapterTrack => {
  const totalMs = track.durationsMs.reduce((sum, duration) => sum + duration, 0);
  if (totalMs > UINT32_MAX) {
    throw createMmeError({
      code: "invalid-tag",
      message: `chapters span ${totalMs} ms, more than a QuickTime chapter track can hold (${UINT32_MAX} ms)`,
    });
  }

  return track;
};

/**
 * Carry the edit list of the title track being replaced over to the new one.
 *
 * @param source - Whole-file bytes.
 * @param titleTrack - The existing title track, when there is one.
 * @returns `{ edts }`, or an empty object when there is nothing usable to carry over.
 */
const carryEdts = (source: Uint8Array, titleTrack: Mp4Track | undefined): { edts?: Uint8Array } => {
  const atom = titleTrack?.trak.children?.find((child) => child.type === "edts");
  const edts =
    atom === undefined
      ? undefined
      : rescaleEdts({ source, edts: atom, fromTimescale: titleTrack?.timescale });
  return edts === undefined ? {} : { edts };
};

/**
 * Collect every track that a `tref` / `chap` of any track lists.
 *
 * @param tracks - All tracks of the file.
 * @returns The referenced tracks, each once, in file order.
 */
const referencedTracks = (tracks: readonly Mp4Track[]): Mp4Track[] => {
  const ids = new Set(tracks.flatMap((track) => track.chapterTrackIds));
  return tracks.filter((track) => track.trackId !== undefined && ids.has(track.trackId));
};

/** Arguments for {@link planNextTrackId}. */
type NextTrackIdArgs = {
  /** `next_track_ID` as found, when `mvhd` holds one. */
  readonly current: { readonly value: number; readonly offset: number } | undefined;
  /** Largest `track_ID` before the write. */
  readonly maxBefore: number;
  /** Largest `track_ID` after the write. */
  readonly maxAfter: number;
};

/**
 * Work out the `next_track_ID` to store in `mvhd`.
 *
 * It must stay above every track in the file. When it was exactly one above
 * the largest ID it follows the tracks down as well as up, so that removing a
 * chapter track this library added restores the value from before. A value
 * that was larger for some other reason is never lowered.
 *
 * @returns The new value and its position, or `undefined` when it stays as it is.
 */
const planNextTrackId = ({
  current,
  maxBefore,
  maxAfter,
}: NextTrackIdArgs): { value: number; offset: number } | undefined => {
  if (current === undefined) {
    return undefined;
  }

  const wanted =
    current.value === maxBefore + 1 ? maxAfter + 1 : Math.max(current.value, maxAfter + 1);
  const value = Math.min(wanted, UINT32_MAX);
  return value === current.value ? undefined : { value, offset: current.offset };
};
