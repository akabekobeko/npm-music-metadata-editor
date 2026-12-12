import { Command, CommanderError } from "commander";
import { ExitCode } from "../../errors/exitCodes.js";
import { writeStderr } from "../../output/writeStderr.js";
import type { CliContext } from "../../types.js";
import { clearChapter } from "./clearChapter.js";
import { listChapter } from "./listChapter.js";
import { setChapter } from "./setChapter.js";
import type { ChapterCommandResult } from "./types.js";

/**
 * Pump a subcommand result onto `process.stdout` / `process.stderr`.
 *
 * Mirrors the helper used by `mme write` and `mme picture`: stderr is only
 * touched when the result has something to say so empty status lines do not
 * leak into pipelines.
 *
 * @param result - The subcommand outcome.
 */
const pump = (result: ChapterCommandResult): void => {
  if (result.stdout !== "") {
    process.stdout.write(result.stdout);
  }

  writeStderr(result.stderr);
};

/**
 * Throw a commander usage error so the bin layer maps it to exit code `2`.
 *
 * @param message - User-facing error message.
 * @returns Never; always throws.
 */
const usageError = (message: string): never => {
  throw new CommanderError(ExitCode.Usage, "mme.usageError", message);
};

/** Raw commander options for `mme chapter list`. */
type ListRawOptions = {
  readonly pretty?: boolean;
  readonly text?: boolean;
};

/** Raw commander options for `mme chapter set`. */
type SetRawOptions = {
  readonly json?: string;
  readonly text?: string;
  readonly overwritePictures?: boolean;
};

/** Raw commander options for `mme chapter clear`. */
type ClearRawOptions = {
  readonly overwritePictures?: boolean;
};

/**
 * Resolve the output notation of `mme chapter list`.
 *
 * @param opts - Raw commander options.
 * @returns The notation to render.
 * @throws {@link CommanderError} when `--pretty` and `--text` are combined.
 */
const resolveListFormat = (opts: ListRawOptions): "json" | "pretty" | "text" => {
  if (opts.pretty === true && opts.text === true) {
    return usageError("--pretty and --text are mutually exclusive");
  }

  if (opts.pretty === true) {
    return "pretty";
  }

  return opts.text === true ? "text" : "json";
};

/**
 * Resolve the input document of `mme chapter set`.
 *
 * @param opts - Raw commander options.
 * @returns The notation and path of the document.
 * @throws {@link CommanderError} unless exactly one of `--json` / `--text`
 *   is given.
 */
const resolveSetSource = (opts: SetRawOptions): { kind: "json" | "text"; path: string } => {
  if (opts.json !== undefined && opts.text !== undefined) {
    return usageError("--json and --text are mutually exclusive");
  }

  if (opts.json !== undefined) {
    return { kind: "json", path: opts.json };
  }

  if (opts.text !== undefined) {
    return { kind: "text", path: opts.text };
  }

  return usageError("one of --json <path> or --text <path> is required");
};

/** Description of `--overwrite-pictures`, shared by `set` and `clear`. */
const OVERWRITE_PICTURES_HELP =
  "allow the write to remove chapter pictures the file already has (MP4)";

/**
 * Build the `mme chapter` subcommand tree (`list` / `set` / `clear`).
 *
 * @param context - Side-channel context (currently the stdin iterable).
 * @returns A configured commander `Command`.
 */
export const createChapterCommand = (context: CliContext): Command => {
  const command = new Command("chapter").description("Manage chapter marks");

  command
    .command("list")
    .description(
      "List chapter marks (JSON by default; --pretty for a table, --text for timed text)",
    )
    .argument("<file>", "input audio file")
    .option("--pretty", "render a human-readable table (not with --text)")
    .option(
      "--text",
      "print one `HH:MM:SS.mmm title` line per chapter; url, picture, end time and nesting are left out (not with --pretty)",
    )
    .action(async (file: string, opts: ListRawOptions) => {
      const result = await listChapter({ file, format: resolveListFormat(opts) });
      pump(result);
    });

  command
    .command("set")
    .description("Replace the chapter list from a JSON document or timed text")
    .argument("<file>", "input audio file")
    .option(
      "--json <path>",
      "JSON array of chapters; `id` and `endMs` may be omitted (`-` reads from stdin; not with --text)",
    )
    .option(
      "--text <path>",
      "timed text, one `HH:MM:SS.mmm title` line per chapter; blank lines and `#` lines are skipped (`-` reads from stdin; not with --json)",
    )
    .option("--overwrite-pictures", OVERWRITE_PICTURES_HELP)
    .action(async (file: string, opts: SetRawOptions) => {
      const result = await setChapter({
        file,
        source: resolveSetSource(opts),
        stdin: context.stdin,
        overwritePictures: opts.overwritePictures === true,
      });
      pump(result);
    });

  command
    .command("clear")
    .description("Remove every chapter mark")
    .argument("<file>", "input audio file")
    .option("--overwrite-pictures", OVERWRITE_PICTURES_HELP)
    .action(async (file: string, opts: ClearRawOptions) => {
      const result = await clearChapter({
        file,
        overwritePictures: opts.overwritePictures === true,
      });
      pump(result);
    });

  command.addHelpText(
    "after",
    [
      "",
      "Chapters work on MP3 / WAV / AIFF (ID3v2), MP4 / M4A / M4B and FLAC / Ogg Vorbis / Opus.",
      "WMA and APE cannot carry chapters: `list` prints an empty list, `set` fails and",
      "`clear` does nothing.",
      "",
      "Timed text (--text) carries only the start time and the title. Piping",
      "`list --text` into `set --text` drops url, picture, end times and nesting;",
      "use JSON to keep them.",
      "",
      "Examples:",
      "  $ mme chapter list song.mp3 --pretty",
      "  $ mme chapter list song.m4a --text > chapters.txt",
      "  $ mme chapter set song.mp3 --json chapters.json",
      "  $ mme chapter set song.flac --text chapters.txt",
      "  $ mme chapter set book.m4b --text chapters.txt --overwrite-pictures",
      "  $ mme chapter clear song.mp3",
    ].join("\n"),
  );

  return command;
};
