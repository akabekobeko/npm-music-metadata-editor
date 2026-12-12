import {
  type ChapterInfo,
  getChapterSupport,
  loadTrack,
  normalizeChapters,
} from "@akabeko/music-metadata-editor";
import { CommanderError } from "commander";
import { createCliError } from "../../errors/cliError.js";
import { ExitCode } from "../../errors/exitCodes.js";
import { describeDroppedFields } from "./describeDroppedFields.js";
import { parseChaptersJson } from "./parseChaptersJson.js";
import { parseChaptersText } from "./parseChaptersText.js";
import { readChapterSource } from "./readChapterSource.js";
import { saveChapters } from "./saveChapters.js";
import type { ChapterCommandResult, ChapterInput } from "./types.js";

/** Arguments accepted by {@link setChapter}. */
type Args = {
  /** Source audio file. */
  readonly file: string;
  /** Where the chapters come from, and in which notation. */
  readonly source: {
    /** `json` for `--json`, `text` for `--text`. */
    readonly kind: "json" | "text";
    /** Path of the document (`-` reads from stdin). */
    readonly path: string;
  };
  /** Stdin iterable used when `source.path === "-"`. */
  readonly stdin: AsyncIterable<Uint8Array>;
  /** `--overwrite-pictures`: allow losing the file's chapter pictures. */
  readonly overwritePictures: boolean;
};

/**
 * Collect every `id` of a chapter tree, parents and nested chapters alike.
 *
 * @param chapters - Chapter tree.
 * @returns The ids, depth first.
 */
const collectIds = (chapters: readonly ChapterInfo[]): string[] =>
  chapters.flatMap((chapter) => [chapter.id, ...collectIds(chapter.subChapters ?? [])]);

/**
 * Fill in what the input left out, using core's `normalizeChapters`: sort by
 * `startMs`, close each chapter at the next one (the last at the track's
 * end) and generate missing ids.
 *
 * Nested `subChapters` ride along untouched. Core only knows the top-level
 * ids, so a generated id can collide with a nested one; that is reported as
 * a usage error rather than written as an ambiguous hierarchy.
 *
 * @param chapters - Validated input.
 * @param durationMs - Track duration, when known.
 * @returns Chapters ready to write.
 * @throws {@link CommanderError} when a generated id duplicates a nested id.
 */
const fillChapters = (
  chapters: readonly ChapterInput[],
  durationMs: number | undefined,
): readonly ChapterInfo[] => {
  const filled = normalizeChapters({
    chapters,
    ...(durationMs === undefined ? {} : { durationMs }),
  });
  const seenIds = new Set<string>();
  const duplicate = collectIds(filled).find((id) => {
    const seen = seenIds.has(id);
    seenIds.add(id);
    return seen;
  });
  if (duplicate !== undefined) {
    throw new CommanderError(
      ExitCode.Usage,
      "mme.usageError",
      `generated "id" value "${duplicate}" is already used in "subChapters"; give every top-level chapter an "id"`,
    );
  }

  return filled;
};

/**
 * Run `mme chapter set <file> --json <path>` / `--text <path>`.
 *
 * Reads and validates the document (file or stdin), fills in omitted `id` /
 * `endMs` values, and rewrites the file with the new chapter list. Any
 * pre-existing chapters are replaced wholesale.
 *
 * - A format that cannot carry chapters is an error, decided by core's
 *   `getChapterSupport`; the file is left untouched.
 * - Fields the format cannot keep are named in a note on stderr; the write
 *   goes ahead.
 * - Chapter pictures already in the file block the write unless
 *   `overwritePictures` is set (see {@link saveChapters}).
 *
 * @returns Buffered stdout / stderr payload.
 * @throws {@link CommanderError} on invalid input, {@link CliError} when the
 *   format has no chapters or the file's chapter pictures would be lost.
 */
export const setChapter = async (args: Args): Promise<ChapterCommandResult> => {
  const text = await readChapterSource({ path: args.source.path, stdin: args.stdin });
  const input = args.source.kind === "json" ? parseChaptersJson(text) : parseChaptersText(text);
  const track = await loadTrack(args.file);
  const formatName = track.audioFormat.toUpperCase();
  const support = getChapterSupport(track.audioFormat);
  if (!support.supported) {
    throw createCliError({
      message: `${formatName} does not support chapters`,
      exitCode: ExitCode.UnsupportedFormat,
    });
  }

  const chapters = fillChapters(input, track.durationMs);
  const notes = describeDroppedFields({ chapters, support, formatName });
  const written = await saveChapters({
    file: args.file,
    track,
    chapters,
    overwritePictures: args.overwritePictures,
  });

  const lines = [...notes.map((note) => `[mme] note: ${note}`), ...written];
  return { stdout: "", stderr: `${lines.join("\n")}\n` };
};
