# @akabeko/music-metadata-editor

[![Test](https://github.com/akabekobeko/npm-music-metadata-editor/actions/workflows/test.yml/badge.svg)](https://github.com/akabekobeko/npm-music-metadata-editor/actions/workflows/test.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

English / [Japanese](README.ja.md)

A Node.js + TypeScript library for reading and writing audio file metadata. Designed as a function-only API (no classes) with first-class support for ESM and Node.js 24+.

## Supported containers / tag formats:

| Container | Read | Write | Notes |
| --- | --- | --- | --- |
| MP3 | ✓ | ✓ | ID3v2.3 / 2.4 + APE Tag + ID3v1 |
| FLAC | ✓ | ✓ | Vorbis Comment + PICTURE block |
| MP4 / M4A / M4B | ✓ | ✓ | iTunes-style atoms (`moov/udta/meta/ilst`) |
| OGG | ✓ | ✓ | Vorbis / Opus comment headers |
| APE | ✓ | ✓ | Monkey's Audio + APE Tag v1/v2 |
| WAV (RIFF) | ✓ | ✓ | LIST INFO + BEXT + ID3 chunk |
| AIFF | ✓ | ✓ | Native annotation chunks + ID3 chunk |
| WMA / ASF | ✓ | ✓ | Content Description + Extended Content |

## Install

```sh
pnpm add @akabeko/music-metadata-editor
# or: npm install @akabeko/music-metadata-editor
```

Requires Node.js 24 or newer.

## Quick start

### Load a track

`loadTrack` accepts both a file path (`string`) and pre-loaded bytes (`Uint8Array`). The returned `Track` is a Plain Object.

```ts
import { loadTrack } from "@akabeko/music-metadata-editor";

const track = await loadTrack("./song.mp3");
console.log(track.audioFormat);   // "mp3"
console.log(track.tag.title);     // "Hello"
console.log(track.tag.artist);    // "akabeko"
console.log(track.durationMs);    // 215000 (or `undefined` when not derivable)
console.log(track.pictures.length);
```

`durationMs` is a read-only audio-derived field. The reader computes it from sample-count / sample-rate / bitrate fields, and `saveTrack` never writes it back to the file (the writer recomputes it on the next read).

It is `undefined` when the source does not carry the values needed (e.g. a stripped-down fixture with no audio frames).

> **MP3 caveat**:
> Only CBR streams are supported.
> VBR-encoded MP3 (Xing / Info / VBRI headers) is not parsed; on VBR files the returned duration is a CBR-based estimate, so it may diverge from the true playback time.

### Save a modified track

```ts
import { loadTrack, saveTrack } from "@akabeko/music-metadata-editor";

const track = await loadTrack("./song.mp3");
const edited = {
  ...track,
  tag: { ...track.tag, title: "New Title", artist: "New Artist" },
};

// Overwrite the source file in place
await saveTrack(edited, { source: "./song.mp3" });

// Or write to a different path
await saveTrack(edited, { source: "./song.mp3", outputPath: "./out.mp3" });

// Or rebuild bytes without writing to a file
const bytes = await saveTrack(edited, { source: await readFile("./song.mp3") });
```

### Delete a field

`Track.tag` (and `WriteOptions.tag`) accepts three states per field:

| Value | Effect |
| --- | --- |
| `undefined` (or absent) | Keep the value already stored in the file |
| `null` | Remove the field from the file |
| `""` (string fields only) | Same as `null`, kept for backwards compatibility |

`null` is the only way to remove numeric fields such as `year` / `bpm` / `rating` / `trackNumber`:

```ts
const edited = {
  ...track,
  tag: { ...track.tag, bpm: null, comment: null },
};

await saveTrack(edited, { source: "./song.flac" });
// (await loadTrack("./song.flac")).tag.bpm === undefined
```

`saveTrack` accepts a `SavableTrack` (a `Track` whose `tag` may carry `null`), so spreading a loaded track and setting a field to `null` type-checks as-is. Formats that store several fields in one physical entry (`year` / `recordingDate` in Vorbis `DATE` or MP4 `©day`, `trackNumber` / `trackTotal` in `trkn`) keep the sibling value when only one side is cleared.

### Edit cover art

```ts
import { loadTrack, saveTrack, PictureKind } from "@akabeko/music-metadata-editor";
import { readFile } from "node:fs/promises";

const track = await loadTrack("./song.mp3");
const cover = await readFile("./cover.jpg");
const edited = {
  ...track,
  pictures: [
    { mimeType: "image/jpeg", kind: PictureKind.CoverFront, data: cover },
  ],
};

await saveTrack(edited, { source: "./song.mp3" });
```

### Edit lyrics

```ts
const edited = {
  ...track,
  lyrics: {
    language: "eng",
    description: "Lyrics",
    unsynchronized: "Hello, world\nLine two\n",
  },
};

await saveTrack(edited, { source: "./song.mp3" });
```

For synchronized lyrics, populate `lyrics.synchronized` with `{ timeMs, text }[]` (sorted by `timeMs`).

### Edit chapters

`Track.chapters` is a `ChapterInfo[]`. `normalizeChapters` builds a writable list from start times alone: it sorts by `startMs`, fills in `endMs` from the next chapter (the track duration for the last one) and assigns an `id` where missing.

```ts
import { loadTrack, normalizeChapters, saveTrack } from "@akabeko/music-metadata-editor";

const track = await loadTrack("./book.m4b");
const chapters = normalizeChapters({
  chapters: [
    { startMs: 0, title: "Intro" },
    { startMs: 15_000, title: "Chapter 1" },
  ],
  durationMs: track.durationMs,
});

await saveTrack({ ...track, chapters }, { source: "./book.m4b" });
```

`saveTrack` always writes `track.chapters` (the field is required on a `Track`): an array replaces the chapters in the file and `[]` removes them. To leave the chapters in a file untouched, use `writeMetadata` and omit `WriteOptions.chapters`.

| Format | Stored as | Kept on write | Count limit |
| --- | --- | --- | --- |
| MP3 / WAV / AIFF | ID3v2 `CHAP` / `CTOC` | `endMs`, `title`, `url`, `picture` | 255 |
| MP4 / M4A / M4B | Nero `chpl` and a QuickTime chapter track (both are written) | `endMs`, `title` | none (255 in the Nero list) |
| FLAC / Ogg Vorbis / Opus | Vorbis Comment `CHAPTERxxx` | `title`, `url` | 999 |
| WMA / APE | — | — | — |

- `getChapterSupport(format)` returns the same information (`supported`, `fields`, `maxCount`, `cappedCopy`), so a caller can tell what a write will drop. Fields a format cannot store and chapters past the count limit are dropped without an error.
- No format stores a `subChapters` hierarchy: only the leaf chapters of a tree are written. On read the list is always flat, including an ID3v2 tag with nested `CTOC` frames.
- Chapters equal to the ones the file already reads as are not rewritten, so saving a loaded `Track` after editing something else keeps what other tools wrote (nested `CTOC` frames, MP4 chapter pictures, loosely written Vorbis Comment entries).
- MP4 chapter pictures are not read. A file that has them carries the warning `MP4_CHAPTER_PICTURES_WARNING_CODE` (`"mp4-chapter-pictures"`), and replacing its chapters throws `chapter-pictures-present` unless `overwriteChapterPictures: true` is passed — the rewrite removes the pictures.
- `parseChapterTimecode` / `formatChapterTimecode` convert between milliseconds and the `HH:MM:SS.mmm` text used by Vorbis Comment and by the CLI's timed-text format.

See [field-mapping.md](https://github.com/akabekobeko/npm-music-metadata-editor/blob/main/docs/field-mapping.md#chapters) for the per-format details.

## Two-layer API

| Layer | Functions | When to use |
| --- | --- | --- |
| High-level | `loadTrack`, `saveTrack` | Most workflows. Returns a stable `Track` Plain Object with `additionalFields` / `warnings` defaults. |
| Low-level | `readMetadata`, `writeMetadata` | When you need the raw `MetadataReadResult` or want to pass `WriteOptions` directly. |

Both layers honour the same `ReadOptions` (e.g. `tagPriority` for MP3) and `format` override for files without recognizable extensions or signatures.

```ts
import { readMetadata } from "@akabeko/music-metadata-editor";

const result = await readMetadata("./song.mp3", { tagPriority: ["ape", "id3v2", "id3v1"] });
```

## Errors and warnings

All thrown errors are `MmeError`, a tagged `Error` with a defined `code`.

```ts
import { loadTrack, isMmeError } from "@akabeko/music-metadata-editor";

try {
  await loadTrack("./mystery.bin");
} catch (error) {
  if (isMmeError(error) && error.code === "unsupported-format") {
    // ...
  }
}
```

| Code | Meaning |
| --- | --- |
| `unsupported-format` | Format could not be detected, or no reader/writer is registered. |
| `invalid-tag` | A tag block was found but its bytes were structurally invalid. |
| `truncated-input` | The input ended before a required structure could be read in full. |
| `unsupported-feature` | The input uses a feature not yet supported (e.g. compression / encryption). |
| `chapter-pictures-present` | Chapters were to be replaced in an MP4 file that carries chapter pictures. Pass `overwriteChapterPictures: true` to remove the pictures and write. |

Recoverable problems do not throw — they are collected as non-fatal diagnostics on `Track.warnings: readonly Warning[]`. For example, a single malformed frame inside an otherwise valid tag falls into this category.

## Field mapping

The mapping between each tag format and the common `TagData` shape is documented in [field-mapping.md](https://github.com/akabekobeko/npm-music-metadata-editor/blob/main/docs/field-mapping.md).

## Documentation

- [docs/](https://github.com/akabekobeko/npm-music-metadata-editor/tree/main/docs) — documentation index
- [docs/rules/](https://github.com/akabekobeko/npm-music-metadata-editor/tree/main/docs/rules) — coding / testing / git rules
- [docs/plan.md](https://github.com/akabekobeko/npm-music-metadata-editor/blob/main/docs/plan.md) — index of per-package implementation plans

## References

Reference implementation:

- [Zeugma440/atldotnet](https://github.com/Zeugma440/atldotnet)
  - C# audio-metadata library used as the behavioural reference for this project.
  - Cross-format compatibility table: [Google Sheet](https://docs.google.com/spreadsheets/d/1Wo9ifsKbBloofdWCsoXziAtaS-QVjqci5aavAV8dt2U/)

Specifications and supporting documentation:

- [ID3v2.3](https://id3.org/id3v2.3.0) / [ID3v2.4 structure](https://id3.org/id3v2.4.0-structure) / [ID3v2.4 frames](https://id3.org/id3v2.4.0-frames)
- [APE Tag (HydrogenAudio wiki)](https://wiki.hydrogenaud.io/index.php?title=APE_key) and [Monkey's Audio](https://www.monkeysaudio.com/)
- [FLAC format](https://xiph.org/flac/format.html) and [Vorbis Comment](https://xiph.org/vorbis/doc/v-comment.html)
- [RFC 3533 — Ogg Encapsulation](https://datatracker.ietf.org/doc/html/rfc3533) and [RFC 7845 — Ogg Encapsulation for Opus](https://datatracker.ietf.org/doc/html/rfc7845)
- [ISO/IEC 14496-12 — ISO Base Media File Format (MP4)](https://en.wikipedia.org/wiki/ISO/IEC_base_media_file_format) and [iTunes Metadata atoms (AtomicParsley)](https://atomicparsley.sourceforge.net/mpeg-4files.html)
- [RIFF (Wikipedia)](https://en.wikipedia.org/wiki/Resource_Interchange_File_Format), [WAV `LIST/INFO`](https://www.recordingblogs.com/wiki/list-chunk-of-a-wave-file), and [AIFF (Wikipedia)](https://en.wikipedia.org/wiki/Audio_Interchange_File_Format)
- [Advanced Systems Format (ASF / WMA)](https://en.wikipedia.org/wiki/Advanced_Systems_Format)
