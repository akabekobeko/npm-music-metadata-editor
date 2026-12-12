import { Buffer } from "node:buffer";
import { chaptersToVorbisComment } from "../../../extras/chapter/converters/chaptersToVorbisComment.js";
import {
  buildVorbisCommentExtras,
  MANAGED_EXTRA_KEYS,
} from "../../../extras/vorbisCommentExtras/buildVorbisCommentExtras.js";
import { isChapterKey } from "../../../extras/vorbisCommentExtras/isChapterKey.js";
import { matchesVorbisCommentChapters } from "../../../extras/vorbisCommentExtras/matchesVorbisCommentChapters.js";
import { tagDataToVorbisComment } from "../../../tags/vorbisComment/tagDataToVorbisComment/tagDataToVorbisComment.js";
import type { VorbisCommentEntry } from "../../../tags/vorbisComment/types.js";
import type { WriteOptions } from "../../../types.js";
import { parseOggHeaders } from "../readOgg/parseOggHeaders.js";
import type { OggPage } from "../types.js";
import { buildCommentPacket } from "./buildCommentPacket.js";
import { buildHeaderPages } from "./buildHeaderPages.js";
import { renumberTrailingPages } from "./renumberTrailingPages.js";

/** Default vendor string used when the source file did not carry one. */
const DEFAULT_VENDOR = "music-metadata-editor";

/**
 * Rewrite an Ogg file (Vorbis or Opus) with new metadata.
 *
 * Strategy (mirrors ATL.NET's `Ogg.WriteAsync`):
 * 1. Parse the source pages and extract the existing comment / Vorbis setup
 *    packet bytes.
 * 2. Build a fresh comment packet with the merged tag. Pictures, lyrics and
 *    chapters replace their existing entries only when the caller supplies
 *    them; otherwise those entries pass through untouched. Chapters equal
 *    to what the file already reads as count as not supplied.
 * 3. Re-page `[comment, setup?]` starting at sequence 1 (the BOS page keeps
 *    sequence 0).
 * 4. Splice the rebuilt header pages between the BOS page and the audio
 *    pages.
 * 5. Renumber & recompute CRC for trailing audio pages so the sequence
 *    remains contiguous.
 *
 * @param input - Original file bytes.
 * @param options - {@link WriteOptions} carrying the tag to merge in.
 * @returns Rebuilt file bytes ready to persist.
 */
export const writeOgg = async (input: Uint8Array, options: WriteOptions): Promise<Uint8Array> => {
  const parsed = parseOggHeaders(input);

  const vendor = parsed.vorbisComment.vendor === "" ? DEFAULT_VENDOR : parsed.vorbisComment.vendor;
  // Chapters the file already reads as are left alone: a loaded track hands
  // them back on every save, and a rewrite would drop the entries the reader
  // skips.
  const chapters =
    options.chapters === undefined ||
    matchesVorbisCommentChapters({
      comments: parsed.vorbisComment.comments,
      chapters: options.chapters,
    })
      ? undefined
      : options.chapters;
  const preserveEntries = filterPreservedExtras({
    entries: parsed.vorbisComment.comments,
    overridePictures: options.pictures !== undefined,
    overrideLyrics: options.lyrics !== undefined,
    overrideChapters: chapters !== undefined,
  });
  const chapterEntries = chaptersToVorbisComment(chapters ?? []);
  const extraEntries = buildVorbisCommentExtras({
    pictures: options.pictures,
    lyrics: options.lyrics,
  });
  const newComment = tagDataToVorbisComment({
    tag: options.tag,
    vendor,
    preserveEntries: [...preserveEntries, ...extraEntries, ...chapterEntries],
  });
  const commentPacket = buildCommentPacket(newComment, parsed.codecInfo.codec);

  const packets: Uint8Array[] =
    parsed.vorbisSetupPacket === undefined
      ? [commentPacket]
      : [commentPacket, parsed.vorbisSetupPacket];

  // BOS page already carries sequence 0; new header pages start at 1.
  const newHeaderPages = buildHeaderPages({
    packets,
    serialNumber: parsed.serialNumber,
    startPageSequence: 1,
  });

  // Layout: [BOS page bytes] + [new header pages] + [renumbered trailing pages].
  const bosPageEnd = bosPageEndOffset(parsed.pages);
  const skipIndices = new Set<number>([0, ...parsed.headerPageIndices]);
  const trailingPages = parsed.pages.filter((_page, index) => !skipIndices.has(index));
  const trailingBytes = renumberTrailingPages({
    source: input,
    pages: trailingPages,
    startPageSequence: newHeaderPages.length + 1,
    serialNumber: parsed.serialNumber,
  });

  const total = Buffer.concat([input.subarray(0, bosPageEnd), ...newHeaderPages, trailingBytes]);
  return new Uint8Array(total.buffer, total.byteOffset, total.byteLength);
};

/** Arguments for {@link filterPreservedExtras}. */
type FilterArgs = {
  /** Source entries (the existing Vorbis Comment). */
  entries: readonly VorbisCommentEntry[];
  /** `true` when `options.pictures` is set — drops `METADATA_BLOCK_PICTURE`. */
  overridePictures: boolean;
  /** `true` when `options.lyrics` is set — drops the lyrics aliases. */
  overrideLyrics: boolean;
  /** `true` when `options.chapters` is set — drops the `CHAPTERxxx` keys. */
  overrideChapters: boolean;
};

/**
 * Drop entries the writer is about to re-emit so the output never carries
 * stale duplicates of the synthesized extras.
 *
 * @returns The filtered entry list, in source order.
 */
const filterPreservedExtras = ({
  entries,
  overridePictures,
  overrideLyrics,
  overrideChapters,
}: FilterArgs): VorbisCommentEntry[] => {
  const dropKeys = new Set(
    MANAGED_EXTRA_KEYS.filter((key) =>
      key === "METADATA_BLOCK_PICTURE" ? overridePictures : overrideLyrics,
    ),
  );
  return entries.filter(
    (entry) =>
      !dropKeys.has(entry.key.toUpperCase()) && !(overrideChapters && isChapterKey(entry.key)),
  );
};

/**
 * Return the byte offset where the BOS page ends, i.e. where the rebuilt
 * comment header pages should start.
 *
 * @param pages - All pages parsed from the input file.
 * @returns Absolute end offset of the BOS page.
 */
const bosPageEndOffset = (pages: readonly OggPage[]): number => {
  const bos = pages[0];
  if (bos === undefined) {
    throw new Error("writeOgg: missing BOS page");
  }

  return bos.pageStart + bos.pageSize;
};
