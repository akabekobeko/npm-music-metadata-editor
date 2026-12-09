import type { Warning } from "../../types.js";

/**
 * One chapter as stored in an MP4 chapter format, before `id` and a missing
 * `endMs` are filled in.
 */
export type Mp4ChapterEntry = {
  /** Start time in milliseconds. */
  readonly startMs: number;
  /** End time in milliseconds. Only QuickTime chapters carry one. */
  readonly endMs?: number;
  /** Title as stored; may be empty. */
  readonly title: string;
};

/** Result of reading one MP4 chapter format. */
export type Mp4ChapterReadResult = {
  /**
   * `true` when the format is present and its chapters were read (possibly
   * cut short). `false` when it is absent or too broken to read.
   */
  readonly found: boolean;
  /** Chapters in file order. */
  readonly chapters: readonly Mp4ChapterEntry[];
  /** Warnings raised while reading. */
  readonly warnings: readonly Warning[];
};

/** Result of reading QuickTime chapters. */
export type QuickTimeChapterReadResult = Mp4ChapterReadResult & {
  /** `track_ID` of each chapter picture track (`jpeg` samples). Their samples are not read. */
  readonly pictureTrackIds: readonly number[];
};
