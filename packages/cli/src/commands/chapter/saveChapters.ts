import {
  type ChapterInfo,
  isMmeError,
  loadTrack,
  MP4_CHAPTER_PICTURES_WARNING_CODE,
  type Track,
} from "@akabeko/music-metadata-editor";
import { createCliError } from "../../errors/cliError.js";
import { saveModifiedTrack } from "../saveModifiedTrack.js";

/** Arguments accepted by {@link saveChapters}. */
type Args = {
  /** Source file to overwrite. */
  readonly file: string;
  /** The track as loaded from `file`. */
  readonly track: Track;
  /** Chapters to write; an empty list removes them. */
  readonly chapters: readonly ChapterInfo[];
  /** `--overwrite-pictures`: allow losing the file's chapter pictures. */
  readonly overwritePictures: boolean;
};

/**
 * Report whether a loaded track has chapter pictures (an MP4 picture track).
 *
 * @param track - Track as loaded from the file.
 * @returns `true` when core attached its chapter-pictures warning.
 */
const hasChapterPictures = (track: Track): boolean =>
  track.warnings.some((warning) => warning.code === MP4_CHAPTER_PICTURES_WARNING_CODE);

/**
 * Write a new chapter list back to the file, guarding existing chapter
 * pictures.
 *
 * Core decides whether the write would remove chapter pictures (an MP4
 * picture track) and refuses with `chapter-pictures-present` unless
 * `overwritePictures` is set; that refusal is reworded here to point at
 * `--overwrite-pictures`. Nothing is written when the write is refused.
 *
 * Allowing the removal does not mean it happened: core leaves the chapters,
 * and with them the pictures, untouched when the new list equals the one in
 * the file. The removal note is therefore based on the file as saved.
 *
 * @returns Stderr lines for the write: a note when pictures were removed,
 *   then the `wrote` status.
 * @throws {@link CliError} when the file has chapter pictures and
 *   `overwritePictures` is `false`.
 */
export const saveChapters = async ({
  file,
  track,
  chapters,
  overwritePictures,
}: Args): Promise<string[]> => {
  try {
    await saveModifiedTrack({
      path: file,
      track: { ...track, chapters },
      overwriteChapterPictures: overwritePictures,
    });
  } catch (error) {
    if (isMmeError(error) && error.code === "chapter-pictures-present") {
      throw createCliError({
        message: `${file} has chapter pictures that would be removed; pass --overwrite-pictures to replace the chapters`,
      });
    }

    throw error;
  }

  const removedPictures =
    overwritePictures && hasChapterPictures(track) && !hasChapterPictures(await loadTrack(file));
  return [
    ...(removedPictures ? ["[mme] note: chapter pictures removed"] : []),
    `[mme] wrote: ${file}`,
  ];
};
