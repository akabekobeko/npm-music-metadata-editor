import type { ChapterDraft, ChapterInfo } from "@akabeko/music-metadata-editor";

/**
 * A chapter as `mme chapter set` accepts it.
 *
 * `id` and `endMs` may be omitted at the top level; core's
 * `normalizeChapters` fills them in. Nested `subChapters` are passed
 * through as written, so they stay complete `ChapterInfo` values; core
 * writes only the leaf chapters of the tree.
 */
export type ChapterInput = ChapterDraft & {
  /** Nested chapters, written as given. */
  readonly subChapters?: readonly ChapterInfo[];
};

/** Buffered output of a `mme chapter` subcommand. */
export type ChapterCommandResult = {
  /** Stdout payload. */
  readonly stdout: string;
  /** Stderr payload (status / note / warning lines). */
  readonly stderr: string;
};
