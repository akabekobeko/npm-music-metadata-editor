import { type Track, type WriteOptions, writeMetadata } from "@akabeko/music-metadata-editor";
import { writeAtomic } from "./write/writeAtomic.js";

/** Arguments accepted by {@link saveModifiedTrack}. */
type Args = {
  /** Source file to overwrite. */
  readonly path: string;
  /** Modified track to persist. */
  readonly track: Track;
  /**
   * Allow a chapter write that removes the chapter pictures an MP4 file
   * already has. Forwarded as `WriteOptions.overwriteChapterPictures`.
   */
  readonly overwriteChapterPictures?: boolean;
};

/**
 * Project a `Track` into the `WriteOptions` shape `writeMetadata` accepts.
 *
 * Mirrors the projection used by `handleWrite` for `mme write` so that the
 * extras subcommands (`picture` / `chapter` / `lyrics`) drive the writer with
 * the same field set: tag, pictures, chapters, lyrics (when set) and the
 * detected audio format.
 *
 * @param track - The post-edit track to persist.
 * @returns The matching `WriteOptions`.
 */
const projectWriteOptions = (track: Track): WriteOptions => ({
  tag: track.tag,
  pictures: track.pictures,
  chapters: track.chapters,
  ...(track.lyrics === undefined ? {} : { lyrics: track.lyrics }),
  format: track.audioFormat,
});

/**
 * Rebuild a track's bytes via `writeMetadata` and atomically replace the
 * source file.
 *
 * Used by every extras subcommand that mutates a single track field
 * (pictures / chapters / lyrics) and writes back in place. Atomicity comes
 * from the same `tmp + rename` helper the `mme write` file branch uses, so
 * partial writes never leave the destination half-rewritten.
 */
export const saveModifiedTrack = async ({
  path,
  track,
  overwriteChapterPictures,
}: Args): Promise<void> => {
  const bytes = await writeMetadata(path, {
    ...projectWriteOptions(track),
    ...(overwriteChapterPictures === true ? { overwriteChapterPictures: true } : {}),
  });
  await writeAtomic(path, bytes);
};
