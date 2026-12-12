import type { ChapterInfo, ChapterSupport } from "@akabeko/music-metadata-editor";

/** Arguments accepted by {@link describeDroppedFields}. */
type Args = {
  /** Chapters about to be written. */
  readonly chapters: readonly ChapterInfo[];
  /** What the target format keeps, from core's `getChapterSupport`. */
  readonly support: ChapterSupport;
  /** Display name of the target format (e.g. `FLAC`). */
  readonly formatName: string;
  /**
   * Number of chapters the file reads as after the save, when known. Core
   * leaves the chapters alone when the list equals the one in the file, so a
   * list longer than `maxCount` is not necessarily cut. With this set, the
   * count note reports the chapters that are actually missing.
   */
  readonly storedCount?: number;
};

/**
 * Report whether a chapter has nested chapters.
 *
 * @param chapter - Chapter to inspect.
 * @returns `true` when `subChapters` is a non-empty list.
 */
const isParent = (chapter: ChapterInfo): boolean =>
  chapter.subChapters !== undefined && chapter.subChapters.length > 0;

/**
 * List every chapter of a tree, parents included, depth first.
 *
 * @param chapters - Chapter tree.
 * @returns All chapters of the tree.
 */
const allChapters = (chapters: readonly ChapterInfo[]): readonly ChapterInfo[] =>
  chapters.flatMap((chapter) => [chapter, ...allChapters(chapter.subChapters ?? [])]);

/**
 * Describe what the target format will not keep of a chapter list.
 *
 * Each returned line is a note for stderr; the write itself goes ahead.
 * Covered: `url`, `picture`, the hierarchy (`subChapters`) and chapters past
 * a count limit — of the format as a whole (`maxCount`) or of one of the
 * copies it writes (`cappedCopy`). A dropped `endMs` is not reported: formats
 * without one derive it from the next chapter, which is how they work rather
 * than a loss.
 *
 * Formats without a hierarchy store only the leaf chapters, so there the
 * `url` / `picture` and count checks look at the leaves.
 *
 * @returns Messages without the `[mme] note: ` prefix; empty when everything
 *   is kept.
 */
export const describeDroppedFields = ({
  chapters,
  support,
  formatName,
  storedCount,
}: Args): string[] => {
  const keeps = (field: ChapterSupport["fields"][number]): boolean =>
    support.fields.includes(field);
  const all = allChapters(chapters);
  const parents = all.filter(isParent);
  const written = keeps("subChapters") ? all : all.filter((chapter) => !isParent(chapter));
  const urls = written.filter((chapter) => chapter.url !== undefined).length;
  const pictures = written.filter((chapter) => chapter.picture !== undefined).length;
  const notes: string[] = [];

  if (!keeps("subChapters") && parents.length > 0) {
    const noun = parents.length === 1 ? "parent chapter" : "parent chapters";
    notes.push(`${formatName} cannot store nested chapters; ${parents.length} ${noun} dropped`);
  }

  if (!keeps("url") && urls > 0) {
    notes.push(`${formatName} cannot store chapter URLs; ${urls} dropped`);
  }

  if (!keeps("picture") && pictures > 0) {
    notes.push(`${formatName} cannot store chapter pictures; ${pictures} dropped`);
  }

  const overLimit =
    support.maxCount === undefined
      ? 0
      : written.length - Math.max(support.maxCount, storedCount ?? 0);
  if (support.maxCount !== undefined && overLimit > 0) {
    notes.push(
      `${formatName} stores at most ${support.maxCount} chapters; ${overLimit} not written`,
    );
  }

  const { cappedCopy } = support;
  if (cappedCopy !== undefined && written.length > cappedCopy.maxCount) {
    notes.push(
      `${formatName} stores at most ${cappedCopy.maxCount} chapters in the ${cappedCopy.name}; ${written.length - cappedCopy.maxCount} not written there`,
    );
  }

  return notes;
};
