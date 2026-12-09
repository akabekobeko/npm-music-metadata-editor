import type { ChapterInfo, PictureInfo } from "@mme/ipc";

/**
 * Compare two optional chapter pictures, bytes included.
 *
 * Unlike the track-level picture comparison in `isTrackDirty`, the image bytes
 * are compared: the result decides whether chapters are sent on save, and a
 * missed difference would silently drop the edit.
 *
 * @param a - First picture.
 * @param b - Second picture.
 * @returns `true` when both are absent or carry the same descriptor and bytes.
 */
const arePicturesEqual = (a: PictureInfo | undefined, b: PictureInfo | undefined): boolean => {
  if (a === b) {
    return true;
  }

  if (a === undefined || b === undefined) {
    return false;
  }

  return (
    a.kind === b.kind &&
    a.mimeType === b.mimeType &&
    (a.description ?? "") === (b.description ?? "") &&
    a.data.byteLength === b.data.byteLength &&
    a.data.every((byte, index) => byte === b.data[index])
  );
};

/**
 * Compare two chapter lists entry by entry, in order.
 *
 * Every field of {@link ChapterInfo} takes part: `id`, `startMs`, `endMs`,
 * `title`, `url`, the bytes of `picture`, and `subChapters` recursively. A
 * missing `subChapters` equals an empty one; a missing `title` or `url` does
 * not equal an empty string, because the two are written differently.
 *
 * @param a - First chapter list.
 * @param b - Second chapter list.
 * @returns `true` when both lists describe the same chapters.
 */
export const areChaptersEqual = (a: readonly ChapterInfo[], b: readonly ChapterInfo[]): boolean => {
  if (a === b) {
    return true;
  }

  if (a.length !== b.length) {
    return false;
  }

  return a.every((chapter, index) => {
    const other = b[index];
    return (
      other !== undefined &&
      chapter.id === other.id &&
      chapter.startMs === other.startMs &&
      chapter.endMs === other.endMs &&
      chapter.title === other.title &&
      chapter.url === other.url &&
      arePicturesEqual(chapter.picture, other.picture) &&
      areChaptersEqual(chapter.subChapters ?? [], other.subChapters ?? [])
    );
  });
};
