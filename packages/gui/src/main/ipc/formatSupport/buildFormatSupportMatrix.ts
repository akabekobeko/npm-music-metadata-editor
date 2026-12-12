import { getChapterSupport } from "@akabeko/music-metadata-editor";
import type { AudioFormat, FormatSupportEntry, TagData } from "../types.js";

/**
 * Common `TagData` keys shared by every {@link AudioFormat} this package supports.
 *
 * Listed once and reused across every entry in {@link buildFormatSupportMatrix}
 * because every container we emit (ID3v2, APE, Vorbis Comment, iTunes atoms,
 * ASF) maps the standard set of textual fields. Format-specific gaps are
 * applied by overriding individual entries below.
 */
const COMMON_TAG_FIELDS: ReadonlyArray<keyof TagData> = [
  "title",
  "artist",
  "album",
  "albumArtist",
  "composer",
  "conductor",
  "producer",
  "lyricist",
  "publisher",
  "copyright",
  "comment",
  "genre",
  "group",
  "description",
  "language",
  "isrc",
  "productId",
  "year",
  "recordingDate",
  "originalReleaseDate",
  "publishingDate",
  "trackNumber",
  "trackTotal",
  "discNumber",
  "discTotal",
  "bpm",
  "rating",
];

/**
 * Per-format capability flags.
 *
 * `pictures` / `lyrics` are the binary toggles consumed by the matrix.
 * Chapter support is not listed here: it comes from core's
 * `getChapterSupport`, so the matrix follows the library as it grows. `tagFields` lets a format opt out of fields the COMMON list assumes
 * — currently only used to drop fields that have no idiomatic mapping in a
 * given container.
 */
type FormatCapability = {
  /** Whether the format can carry embedded pictures. */
  readonly pictures: boolean;
  /** Whether the format can carry lyrics. */
  readonly lyrics: boolean;
  /**
   * Whether the format records a per-picture kind (picture type). `false` for
   * MP4 `covr`, which has no role field — only the image bytes round-trip.
   */
  readonly pictureKind: boolean;
  /** When set, replaces {@link COMMON_TAG_FIELDS} for this format. */
  readonly tagFields?: ReadonlyArray<keyof TagData>;
};

/**
 * Capability table indexed by {@link AudioFormat}.
 *
 * The values reflect what `@akabeko/music-metadata-editor` core writes today.
 * Snapshot tests in `buildFormatSupportMatrix.test.ts` pin the resolved matrix
 * so any divergence with a future core release surfaces as a visible diff.
 */
const CAPABILITIES: Readonly<Record<AudioFormat, FormatCapability>> = {
  mp3: { pictures: true, lyrics: true, pictureKind: true },
  flac: { pictures: true, lyrics: true, pictureKind: true },
  mp4: { pictures: true, lyrics: true, pictureKind: false },
  m4a: { pictures: true, lyrics: true, pictureKind: false },
  ogg: { pictures: true, lyrics: true, pictureKind: true },
  opus: { pictures: true, lyrics: true, pictureKind: true },
  wav: { pictures: true, lyrics: true, pictureKind: true },
  aiff: { pictures: true, lyrics: true, pictureKind: true },
  wma: { pictures: true, lyrics: true, pictureKind: true },
  ape: { pictures: true, lyrics: true, pictureKind: true },
};

/**
 * Formats whose first chapter is read back as starting at zero.
 *
 * MP4 writes a QuickTime chapter track next to the Nero list, and a track
 * covers the timeline from its start, so a first chapter that begins later is
 * stretched back to zero. Core's `getChapterSupport` does not describe this.
 */
const FIRST_CHAPTER_AT_ZERO_FORMATS: ReadonlySet<AudioFormat> = new Set(["mp4", "m4a"]);

/**
 * Static {@link AudioFormat} ordering for {@link buildFormatSupportMatrix}.
 *
 * Keeping the order stable in source means the snapshot test does not flap on
 * `Object.keys` iteration order.
 */
const FORMAT_ORDER: readonly AudioFormat[] = [
  "mp3",
  "flac",
  "mp4",
  "m4a",
  "ogg",
  "opus",
  "wav",
  "aiff",
  "wma",
  "ape",
];

/**
 * Materialise the format-support matrix consumed by `mme:formatSupport:list`.
 *
 * Pure function (no I/O, no `this`). The output is a fresh array on every call
 * so callers can safely mutate it without polluting the static tables.
 *
 * @returns One {@link FormatSupportEntry} per registered {@link AudioFormat},
 *   in the order defined by {@link FORMAT_ORDER}.
 */
export const buildFormatSupportMatrix = (): readonly FormatSupportEntry[] =>
  FORMAT_ORDER.map((format) => {
    const capability = CAPABILITIES[format];
    const chapters = getChapterSupport(format);
    return {
      format,
      writableTagFields: capability.tagFields ?? COMMON_TAG_FIELDS,
      supportsPictures: capability.pictures,
      supportsChapters: chapters.supported,
      chapterFields: [...chapters.fields],
      ...(chapters.maxCount === undefined ? {} : { maxChapters: chapters.maxCount }),
      ...(chapters.cappedCopy === undefined
        ? {}
        : { chapterCappedCopy: { ...chapters.cappedCopy } }),
      firstChapterStartsAtZero: chapters.supported && FIRST_CHAPTER_AT_ZERO_FORMATS.has(format),
      supportsLyrics: capability.lyrics,
      supportsPictureKind: capability.pictureKind,
    };
  });
