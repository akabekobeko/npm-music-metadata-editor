import { readFile } from "node:fs/promises";
import { collectStdin } from "../read/collectStdin.js";

/** Arguments accepted by {@link readChapterSource}. */
type Args = {
  /** `--json` / `--text` value supplied by the user. `-` reads from stdin. */
  readonly path: string;
  /** Stdin iterable used when `path === "-"`. */
  readonly stdin: AsyncIterable<Uint8Array>;
};

/**
 * Read a chapter document (JSON or timed text) and decode it as UTF-8.
 *
 * @returns The decoded text.
 */
export const readChapterSource = async ({ path, stdin }: Args): Promise<string> => {
  const bytes = path === "-" ? await collectStdin(stdin) : await readFile(path);
  return Buffer.from(bytes).toString("utf8");
};
