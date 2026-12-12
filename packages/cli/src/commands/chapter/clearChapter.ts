import { getChapterSupport, loadTrack } from "@akabeko/music-metadata-editor";
import { saveChapters } from "./saveChapters.js";
import type { ChapterCommandResult } from "./types.js";

/** Arguments accepted by {@link clearChapter}. */
type Args = {
  /** Source audio file. */
  readonly file: string;
  /** `--overwrite-pictures`: allow losing the file's chapter pictures. */
  readonly overwritePictures: boolean;
};

/**
 * Run `mme chapter clear <file>`.
 *
 * Writes an empty chapter list back to the file. A format that cannot carry
 * chapters has nothing to remove, so the command succeeds without touching
 * the file. Chapter pictures already in the file block the write unless
 * `overwritePictures` is set (see {@link saveChapters}).
 *
 * @returns Buffered stdout / stderr payload.
 * @throws {@link CliError} when the file's chapter pictures would be lost.
 */
export const clearChapter = async (args: Args): Promise<ChapterCommandResult> => {
  const track = await loadTrack(args.file);
  if (!getChapterSupport(track.audioFormat).supported) {
    const formatName = track.audioFormat.toUpperCase();
    return {
      stdout: "",
      stderr: `[mme] note: ${formatName} does not support chapters; nothing to clear\n`,
    };
  }

  const written = await saveChapters({
    file: args.file,
    track,
    chapters: [],
    overwritePictures: args.overwritePictures,
  });
  return { stdout: "", stderr: `${written.join("\n")}\n` };
};
