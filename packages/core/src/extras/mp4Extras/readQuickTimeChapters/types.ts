import type { Atom } from "../../../formats/mp4/atom/types.js";

/** What chapter handling needs to know about one `trak`. */
export type Mp4Track = {
  /** The `trak` atom. */
  readonly trak: Atom;
  /** `track_ID` from `tkhd`, when readable. */
  readonly trackId?: number;
  /** Handler type from `mdia.hdlr` (`"soun"`, `"text"`, `"vide"`, …), when readable. */
  readonly handlerType?: string;
  /** Ticks per second from `mdia.mdhd`, when readable. */
  readonly timescale?: number;
  /** Track IDs listed by the first `tref` / `chap`; empty when there is none. */
  readonly chapterTrackIds: readonly number[];
  /** Type of the first sample entry in `stsd` (`"mp4a"`, `"text"`, `"jpeg"`, …), when readable. */
  readonly sampleEntryType?: string;
  /** The track's sample table (`mdia.minf.stbl`), when present. */
  readonly stbl?: Atom;
};

/** Position and duration of one sample. */
export type Mp4Sample = {
  /** Absolute offset of the sample bytes in the file. */
  readonly offset: number;
  /** Size of the sample in bytes. */
  readonly size: number;
  /** Duration in ticks of the track's timescale. */
  readonly durationTicks: number;
};

/** Result of `readSampleTable`: the samples, or why the table cannot be used. */
export type SampleTableResult =
  | {
      readonly ok: true;
      /** Samples in decoding order, each one inside the file. Capped at `MAX_QUICKTIME_CHAPTERS`. */
      readonly samples: readonly Mp4Sample[];
      /** Sample count the table declares; larger than `samples.length` when the cap applied. */
      readonly declaredCount: number;
    }
  | {
      readonly ok: false;
      /** Short description of the defect, for a warning message. */
      readonly reason: string;
    };

/** Tracks that make up the QuickTime chapters of a file. */
export type ChapterTracks = {
  /** First track carrying a `tref` / `chap` reference. */
  readonly referrer: Mp4Track;
  /** Referenced text track holding the titles, when there is one. */
  readonly titleTrack?: Mp4Track;
  /** Referenced tracks holding chapter pictures (still images: `jpeg` or `png ` samples). */
  readonly pictureTracks: readonly Mp4Track[];
};
