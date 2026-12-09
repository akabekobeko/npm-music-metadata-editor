import type { Atom } from "../../../formats/mp4/atom/types.js";
import { computeDurationMs } from "../../../formats/mp4/readMp4/computeDurationMs.js";
import type { ChapterInfo } from "../../../types.js";
import { flattenChapters } from "../../chapter/flattenChapters.js";
import { readNeroChapters } from "../readNeroChapters.js";
import { readQuickTimeChapters } from "../readQuickTimeChapters/readQuickTimeChapters.js";
import { selectMp4Chapters } from "../selectMp4Chapters.js";

/** Arguments for {@link matchesExistingChapters}. */
type Args = {
  /** Whole-file bytes (where atom offsets point). */
  readonly source: Uint8Array;
  /** Top-level atoms of the file. */
  readonly tree: readonly Atom[];
  /** Chapters handed to the writer. */
  readonly chapters: readonly ChapterInfo[];
};

/**
 * Tell whether the chapters handed to the writer are the ones the file
 * already reads as.
 *
 * A track loaded from a file always carries its chapters, so saving it back
 * after editing something else hands them over again. Rewriting them would
 * not be harmless for MP4: only titles and times survive a rewrite, and a
 * file with chapter pictures or interleaved chapter samples would have the
 * whole save rejected. When this returns `true` the writer leaves every
 * chapter atom and sample exactly as it is.
 *
 * The comparison is the one a round trip can pass: leaf chapters in
 * `startMs` order, by start, end and title, where a missing title equals an
 * empty one. `id`, `url`, `picture` and the hierarchy are not stored by MP4
 * and take no part.
 *
 * @returns `true` when writing `chapters` would not change what the file reads as.
 */
export const matchesExistingChapters = ({ source, tree, chapters }: Args): boolean => {
  const existing = selectMp4Chapters({
    nero: readNeroChapters(source, tree),
    quickTime: readQuickTimeChapters(source, tree),
    durationMs: computeDurationMs(source, tree),
  }).chapters;
  const requested = flattenChapters(chapters).toSorted((a, b) => a.startMs - b.startMs);
  return (
    requested.length === existing.length &&
    requested.every((chapter, index) => {
      const other = existing[index];
      return (
        other !== undefined &&
        Math.round(chapter.startMs) === other.startMs &&
        Math.round(chapter.endMs) === other.endMs &&
        (chapter.title ?? "") === (other.title ?? "")
      );
    })
  );
};
