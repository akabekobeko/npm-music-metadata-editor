import type { ChapterInfo, Warning } from "../../types.js";
import { normalizeChapters } from "../chapter/normalizeChapters.js";
import {
  MP4_CHAPTER_MISMATCH_WARNING_CODE,
  MP4_CHAPTER_PICTURES_WARNING_CODE,
} from "./constants.js";
import type { Mp4ChapterEntry, Mp4ChapterReadResult, QuickTimeChapterReadResult } from "./types.js";

/**
 * Largest gap between a Nero and a QuickTime start time still treated as the
 * same time. The two formats count in different units (100 ns against the
 * text track's timescale), so the same instant can round a millisecond apart.
 */
const START_TOLERANCE_MS = 1;

/** Arguments for {@link selectMp4Chapters}. */
type Args = {
  /** Result of `readNeroChapters`. */
  readonly nero: Mp4ChapterReadResult;
  /** Result of `readQuickTimeChapters`. */
  readonly quickTime: QuickTimeChapterReadResult;
  /** Movie duration in milliseconds; closes the last Nero chapter when known. */
  readonly durationMs?: number;
};

/** Result of {@link selectMp4Chapters}. */
type Result = {
  /** Chapters of the adopted format, in `startMs` order. */
  readonly chapters: ChapterInfo[];
  /** Warnings of both readers, then the ones raised here. */
  readonly warnings: Warning[];
};

/**
 * Pick the chapters to report from the two MP4 chapter formats.
 *
 * QuickTime wins unless Nero has more chapters (a stale QuickTime track left
 * behind by a Nero-only edit). This is ATL.NET's default rule; QuickTime
 * carries end times and has no title length limit.
 *
 * The adopted list is ordered by `startMs`, gets `chp1`, `chp2`, … as `id`,
 * and drops empty titles. Nero chapters end where the next one starts, the
 * last one at `durationMs`.
 *
 * Warnings are added when both formats were read but disagree in count or
 * start times (naming the adopted format), and when the file has a chapter
 * picture track — whichever format was adopted.
 *
 * @returns The chapters and every warning to surface.
 */
export const selectMp4Chapters = ({ nero, quickTime, durationMs }: Args): Result => {
  const useQuickTime = quickTime.chapters.length >= nero.chapters.length;
  const adopted = useQuickTime ? quickTime.chapters : nero.chapters;
  const warnings: Warning[] = [...nero.warnings, ...quickTime.warnings];

  if (nero.found && quickTime.found) {
    const difference = describeDifference(nero.chapters, quickTime.chapters);
    if (difference !== undefined) {
      warnings.push({
        severity: "warn",
        code: MP4_CHAPTER_MISMATCH_WARNING_CODE,
        message: `Nero and QuickTime chapters disagree (${difference}); using ${useQuickTime ? "QuickTime" : "Nero"}`,
      });
    }
  }

  if (quickTime.pictureTrackIds.length > 0) {
    warnings.push({
      severity: "info",
      code: MP4_CHAPTER_PICTURES_WARNING_CODE,
      message: `chapter pictures (track ${quickTime.pictureTrackIds.join(", ")}) are not read; rewriting the chapters discards them`,
    });
  }

  const chapters = normalizeChapters({
    chapters: adopted.map(({ startMs, endMs, title }) => ({
      startMs,
      ...(endMs === undefined ? {} : { endMs }),
      ...(title === "" ? {} : { title }),
    })),
    durationMs,
  });
  return { chapters, warnings };
};

/**
 * Compare the chapter lists of the two formats by count, then by start time.
 *
 * @param nero - Nero chapters.
 * @param quickTime - QuickTime chapters.
 * @returns What differs, or `undefined` when the lists agree.
 */
const describeDifference = (
  nero: readonly Mp4ChapterEntry[],
  quickTime: readonly Mp4ChapterEntry[],
): string | undefined => {
  if (nero.length !== quickTime.length) {
    return `Nero has ${nero.length}, QuickTime has ${quickTime.length}`;
  }

  const sortedStarts = (chapters: readonly Mp4ChapterEntry[]): number[] =>
    chapters.map((chapter) => chapter.startMs).toSorted((a, b) => a - b);
  const quickTimeStarts = sortedStarts(quickTime);
  const differs = sortedStarts(nero).some(
    (startMs, index) => Math.abs(startMs - (quickTimeStarts[index] as number)) > START_TOLERANCE_MS,
  );
  return differs ? "start times differ" : undefined;
};
