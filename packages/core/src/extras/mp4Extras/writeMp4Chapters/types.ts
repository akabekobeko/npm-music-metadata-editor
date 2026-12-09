import type { Atom } from "../../../formats/mp4/atom/types.js";
import type { ByteEdit } from "../../../formats/mp4/writeMp4/types.js";
import type { ChapterInfo } from "../../../types.js";

/** The QuickTime chapter track a write adds. */
export type PlannedChapterTrack = {
  /** `track_ID` of the new track. */
  readonly trackId: number;
  /** The existing `trak` that will refer to it through `tref` / `chap`. */
  readonly referrer: Atom;
  /** Duration of each chapter in milliseconds. */
  readonly durationsMs: readonly number[];
  /** Size of each title sample in bytes. */
  readonly sampleSizes: readonly number[];
  /** Ticks per second of the movie. */
  readonly movieTimescale: number;
  /** Creation time for the new track, in seconds since 1904. */
  readonly creationTime: number;
  /** Modification time for the new track, in seconds since 1904. */
  readonly modificationTime: number;
  /** `edts` atom of the track being replaced, when it had one. */
  readonly edts?: Uint8Array;
  /** Where the title samples go, in terms of the original file. */
  readonly samples: {
    /** Offset the samples are written at. */
    readonly offset: number;
    /** Length of the old samples they replace; 0 for an insertion. */
    readonly oldLength: number;
    /** Total length of the new samples. */
    readonly newLength: number;
  };
};

/**
 * Everything decided about a chapter write before any byte is assembled.
 *
 * Built by `planMp4Chapters`, which also does every check that can reject the
 * write, so a plan in hand means the write goes through.
 */
export type Mp4ChapterPlan = {
  /** Leaf chapters to write, in `startMs` order. Empty when chapters are being removed. */
  readonly chapters: readonly ChapterInfo[];
  /** Existing chapter tracks (titles, and pictures when allowed) to drop from `moov`. */
  readonly removedTraks: readonly Atom[];
  /** `track_ID`s of {@link removedTraks}. */
  readonly removedTrackIds: ReadonlySet<number>;
  /** The track to add; absent when there is no chapter to write. */
  readonly track?: PlannedChapterTrack;
  /** New `next_track_ID` and where `mvhd` holds it, when it has to change. */
  readonly nextTrackId?: { readonly value: number; readonly offset: number };
  /** Changes outside `moov`: samples inside `mdat` and the `mdat` sizes. */
  readonly dataEdits: readonly ByteEdit[];
};
