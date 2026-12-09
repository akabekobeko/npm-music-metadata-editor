import { lyricsToMp4Lyr } from "../../../extras/lyrics/converters/lyricsToMp4Lyr.js";
import { buildNeroChapters } from "../../../extras/mp4Extras/writeMp4Chapters/buildNeroChapters.js";
import { matchesExistingChapters } from "../../../extras/mp4Extras/writeMp4Chapters/matchesExistingChapters.js";
import { planMp4Chapters } from "../../../extras/mp4Extras/writeMp4Chapters/planMp4Chapters.js";
import type { TagData, WriteOptions } from "../../../types.js";
import { fillNumberPairs } from "../../../utils/tagPatch/fillNumberPairs.js";
import { findAtom } from "../atom/findAtom.js";
import { tagToItunesAtoms } from "../itunes/tagToItunesAtoms/tagToItunesAtoms.js";
import { tombstoneAtom } from "../itunes/tagToItunesAtoms/tombstoneAtom.js";
import { writeIlst } from "../itunes/writeIlst/writeIlst.js";
import { parseMp4 } from "../readMp4/parseMp4.js";
import type { ItunesAtom } from "../types.js";
import { assembleFile } from "./assembleFile.js";
import { buildMetaAtom } from "./buildMetaAtom.js";
import { buildMoovAtom } from "./buildMoovAtom.js";
import { buildUdtaAtom } from "./buildUdtaAtom.js";
import { mergeIlstAtoms } from "./mergeIlstAtoms.js";

/**
 * Rewrite an MP4 file with new metadata.
 *
 * Strategy:
 * 1. Parse the original file to locate `moov` and the existing ilst atoms.
 * 2. Project the requested tag onto the canonical iTunes ilst form, merging
 *    with the file's existing entries to preserve unknown atoms. Fields set
 *    to `null` / `""` become tombstones that `mergeIlstAtoms` turns into
 *    deletions. When `options.pictures` / `options.lyrics` is supplied,
 *    replace any existing `covr` / `©lyr` atoms with synthesized ones; an
 *    empty pictures array (or lyrics with no text) drops the existing atom
 *    entirely via the same tombstone mechanism.
 * 3. When `options.chapters` is supplied and differs from what the file
 *    reads as, plan the chapter rewrite: the existing Nero (`chpl`) and
 *    QuickTime (text track) chapters are removed and both are written anew.
 *    Otherwise chapters are not touched at all.
 * 4. Rebuild `moov` (`udta/meta/ilst`, plus the chapter atoms) and assemble
 *    the new file: the rebuilt `moov` in place of the original, and the
 *    chapter title samples inside `mdat`.
 * 5. Move every `stco` / `co64` entry by however much the bytes in front of
 *    it grew or shrank, so the audio frames inside `mdat` stay addressable.
 *
 * @param source - Original file bytes.
 * @param options - {@link WriteOptions} carrying the tag fields plus optional
 *   pictures / lyrics to embed.
 * @returns The rebuilt file bytes.
 * @throws when the source has no `moov` (an unrecoverable structural error).
 * @throws {@link MmeError} when the chapters cannot be rewritten: see
 *   `planMp4Chapters`. The file is then not changed at all, tag included.
 */
export const writeMp4 = async (source: Uint8Array, options: WriteOptions): Promise<Uint8Array> => {
  const parsed = parseMp4(source);
  const { moov } = parsed;
  if (moov === undefined) {
    throw new Error("writeMp4: source has no moov atom");
  }

  const incoming = collectIncomingAtoms({ options, existingTag: parsed.metadata.tag });
  const merged = mergeIlstAtoms(parsed.metadata.ilstAtoms, incoming);

  // Chapters the file already reads as are left alone: a loaded track hands
  // them back on every save. Planning does every check that can reject a
  // chapter write, so nothing is assembled for a write that will not go through.
  const chapterPlan =
    options.chapters === undefined ||
    matchesExistingChapters({ source, tree: parsed.tree, chapters: options.chapters })
      ? undefined
      : planMp4Chapters({
          source,
          tree: parsed.tree,
          moov,
          chapters: options.chapters,
          overwriteChapterPictures: options.overwriteChapterPictures === true,
        });

  const ilstPayload = writeIlst(merged);
  const newMeta = buildMetaAtom(ilstPayload);
  const udta = findAtom(parsed.tree, ["moov", "udta"]);
  const newUdta = buildUdtaAtom({
    source,
    udta,
    newMeta,
    ...(chapterPlan === undefined
      ? {}
      : { neroChapters: definedOnly({ chpl: buildNeroChapters(chapterPlan.chapters) }) }),
  });

  return assembleFile({
    source,
    moov,
    dataEdits: chapterPlan?.dataEdits ?? [],
    ...(chapterPlan?.track === undefined ? {} : { samples: chapterPlan.track.samples }),
    buildMoov: (layout) =>
      buildMoovAtom({
        source,
        moov,
        newUdta,
        layout,
        ...(chapterPlan === undefined ? {} : { chapterPlan }),
      }),
  });
};

/**
 * Wrap an optional `chpl` atom for `buildUdtaAtom`, leaving the key out when
 * there is no atom (the project compiles with `exactOptionalPropertyTypes`).
 *
 * @param value - Object whose `chpl` may be `undefined`.
 * @returns `{ chpl }`, or `{}` when there is none.
 */
const definedOnly = ({ chpl }: { chpl: Uint8Array | undefined }): { chpl?: Uint8Array } =>
  chpl === undefined ? {} : { chpl };

/** Arguments for {@link collectIncomingAtoms}. */
type CollectArgs = {
  /** User-supplied write options. */
  options: WriteOptions;
  /** Tag fields decoded from the source file's ilst. */
  existingTag: TagData;
};

/**
 * Build the list of ilst atoms to splice in:
 * - `tagToItunesAtoms` projects the tag fields (and `covr` when pictures are supplied).
 *   Half-specified `trkn` / `disk` pairs are completed from `existingTag`
 *   first (see {@link fillNumberPairs}) because both halves share one atom.
 * - {@link lyricsToMp4Lyr} appends `©lyr` when lyrics are supplied; lyrics
 *   that resolve to no atom yield a `©lyr` tombstone so the existing frame
 *   is dropped.
 *
 * @returns Atoms to merge into the existing ilst list.
 */
const collectIncomingAtoms = ({ options, existingTag }: CollectArgs): ItunesAtom[] => {
  const tag = fillNumberPairs({ patch: options.tag, existing: existingTag });
  const out: ItunesAtom[] = [...tagToItunesAtoms({ tag, pictures: options.pictures })];
  if (options.lyrics !== undefined) {
    out.push(lyricsToMp4Lyr(options.lyrics) ?? tombstoneAtom({ name: "©lyr" }));
  }

  return out;
};
