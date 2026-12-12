import type { Id3v2Tag } from "../../tags/id3v2/types.js";
import type { ChapterInfo, PictureInfo } from "../../types.js";
import { flattenChapters } from "../chapter/flattenChapters.js";
import { readId3v2Extras } from "./readId3v2Extras.js";

/** Arguments for {@link matchesId3v2Chapters}. */
type Args = {
  /** ID3v2 tag of the file, when it has one. */
  readonly tag: Id3v2Tag | undefined;
  /** Chapters handed to the writer. */
  readonly chapters: readonly ChapterInfo[];
  /** ID3v2 major version the tag is about to be written as. */
  readonly majorVersion: 3 | 4;
};

/**
 * Tell whether the chapters handed to the writer are the ones the ID3v2 tag
 * already reads as.
 *
 * A track loaded from a file always carries its chapters, so saving it back
 * after editing something else hands them over again. Rewriting them would
 * not be harmless: the writer emits one flat `CTOC`, so a nested table of
 * contents written by another tool would be lost, along with any `CHAP`
 * sub-frame the reader does not surface. When this returns `true` the writer
 * keeps every `CHAP` and `CTOC` frame, changing only the byte offsets of a
 * `CHAP` (see `clearChapByteOffsets`).
 *
 * The comparison is the one a round trip can pass: leaf chapters in the order
 * given (the writer does not sort them), by `id`, start and end (fractional
 * milliseconds dropped, as the writer does), title, url and picture, where a
 * missing title or url equals an empty one. The count limit of the writer
 * takes no part: a tag that reads as more than 255 chapters is kept whole.
 *
 * The sub-frames of a kept frame are written back byte for byte, and those
 * embedded in a `CHAP` / `CTOC` are laid out differently in v2.3 and v2.4. A tag that
 * holds such frames and is written as another version therefore never
 * matches; its chapters are rebuilt for the target version.
 *
 * @returns `true` when writing `chapters` would not change what the tag reads as.
 */
export const matchesId3v2Chapters = ({ tag, chapters, majorVersion }: Args): boolean => {
  if (
    tag !== undefined &&
    tag.majorVersion !== majorVersion &&
    tag.frames.some((frame) => frame.id === "CHAP" || frame.id === "CTOC")
  ) {
    return false;
  }

  const existing = tag === undefined ? [] : readId3v2Extras(tag).chapters;
  const requested = flattenChapters(chapters);
  return (
    requested.length === existing.length &&
    requested.every((chapter, index) => {
      const other = existing[index];
      return (
        other !== undefined &&
        chapter.id === other.id &&
        Math.floor(chapter.startMs) === other.startMs &&
        Math.floor(chapter.endMs) === other.endMs &&
        (chapter.title ?? "") === (other.title ?? "") &&
        (chapter.url ?? "") === (other.url ?? "") &&
        isSamePicture(chapter.picture, other.picture)
      );
    })
  );
};

/**
 * Compare two chapter pictures by everything a `CHAP` frame stores of them.
 *
 * @param a - One picture, or `undefined` for none.
 * @param b - The other picture, or `undefined` for none.
 * @returns `true` when both are absent or both carry the same picture.
 */
const isSamePicture = (a: PictureInfo | undefined, b: PictureInfo | undefined): boolean => {
  if (a === undefined || b === undefined) {
    return a === b;
  }

  return (
    a.mimeType === b.mimeType &&
    a.kind === b.kind &&
    (a.description ?? "") === (b.description ?? "") &&
    a.data.length === b.data.length &&
    a.data.every((byte, index) => byte === b.data[index])
  );
};
