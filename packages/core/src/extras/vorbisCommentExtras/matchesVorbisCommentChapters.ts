import type { VorbisCommentEntry } from "../../tags/vorbisComment/types.js";
import type { ChapterInfo } from "../../types.js";
import { vorbisCommentToChapters } from "../chapter/converters/vorbisCommentToChapters.js";
import { flattenChapters } from "../chapter/flattenChapters.js";

/** Arguments for {@link matchesVorbisCommentChapters}. */
type Args = {
  /** Vorbis Comment entries of the file, in file order. */
  readonly comments: readonly VorbisCommentEntry[];
  /** Chapters handed to the writer. */
  readonly chapters: readonly ChapterInfo[];
};

/**
 * Tell whether the chapters handed to the writer are the ones the Vorbis
 * Comment entries already read as.
 *
 * A track loaded from a file always carries its chapters, so saving it back
 * after editing something else hands them over again. Rewriting them would
 * not be harmless: the numbers and time notation are normalized, and chapter
 * entries the reader skips (a `NAME` without a start time, an unparseable
 * time) are removed. When this returns `true` the writer leaves every
 * chapter entry exactly as it is.
 *
 * The comparison is the one a round trip can pass: leaf chapters in
 * `startMs` order, by start (fractional milliseconds dropped, as the writer
 * does), title and url, where a missing title or url equals an empty one.
 * `id`, `endMs`, `picture` and the hierarchy are not stored by Vorbis Comment
 * and take no part.
 *
 * @returns `true` when writing `chapters` would not change what the file reads as.
 */
export const matchesVorbisCommentChapters = ({ comments, chapters }: Args): boolean => {
  const existing = vorbisCommentToChapters({ comments }).chapters;
  const requested = flattenChapters(chapters).toSorted((a, b) => a.startMs - b.startMs);
  return (
    requested.length === existing.length &&
    requested.every((chapter, index) => {
      const other = existing[index];
      return (
        other !== undefined &&
        Math.floor(chapter.startMs) === other.startMs &&
        (chapter.title ?? "") === (other.title ?? "") &&
        (chapter.url ?? "") === (other.url ?? "")
      );
    })
  );
};
