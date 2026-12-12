import { loadTrack, MP4_CHAPTER_PICTURES_WARNING_CODE } from "@akabeko/music-metadata-editor";
import { formatChaptersPretty } from "./formatChaptersPretty.js";
import { formatChaptersText } from "./formatChaptersText.js";
import type { ChapterCommandResult } from "./types.js";

/** Arguments accepted by {@link listChapter}. */
type Args = {
  /** Source audio file. */
  readonly file: string;
  /** Output notation: JSON array, human-readable table or timed text. */
  readonly format: "json" | "pretty" | "text";
};

/**
 * Run `mme chapter list <file>`.
 *
 * Loads the track, then renders `track.chapters` as a JSON array (2-space
 * indentation, like the rest of the CLI output), the pretty table from
 * {@link formatChaptersPretty} or the timed text from
 * {@link formatChaptersText}.
 *
 * When the file has chapter pictures (which `set` / `clear` refuse to
 * remove without `--overwrite-pictures`), core's read warning is passed on
 * to stderr.
 *
 * @returns Buffered stdout / stderr payload.
 */
export const listChapter = async (args: Args): Promise<ChapterCommandResult> => {
  const track = await loadTrack(args.file);
  const stderr = track.warnings
    .filter((warning) => warning.code === MP4_CHAPTER_PICTURES_WARNING_CODE)
    .map((warning) => `[warn] ${warning.message}\n`)
    .join("");

  if (args.format === "pretty") {
    return { stdout: formatChaptersPretty(track.chapters), stderr };
  }

  if (args.format === "text") {
    return { stdout: formatChaptersText(track.chapters), stderr };
  }

  return { stdout: `${JSON.stringify(track.chapters, null, 2)}\n`, stderr };
};
