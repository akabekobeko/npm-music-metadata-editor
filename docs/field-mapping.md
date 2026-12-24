# Field Mapping

English / [Japanese](field-mapping.ja.md)


This document maps each tag format to the common `TagData` shape exposed by `loadTrack` / `readMetadata`. The returned `TagData` uses the same names regardless of the underlying container.

## Legend

- `—` … the format has no equivalent key, or the key is not used.
- When a target field can be sourced from multiple keys, the leftmost match wins (this applies to Vorbis Comment / APE).
- Numeric fields (`year` / `trackNumber`, etc.) are parsed from strings via `Number.parseInt(_, 10)`.

## Common fields

| `TagData` field | ID3v2 (text frame) | ID3v1 | Vorbis Comment | APE | MP4 (iTunes atom) | RIFF (LIST INFO) | AIFF (native) | WMA (Content / Extended) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `title` | `TIT2` | `TIT` (offset 3) | `TITLE` | `TITLE` | `©nam` | `INAM` / `TITL` | `NAME` | `WM/TITLE` |
| `artist` | `TPE1` | `ART` (offset 33) | `ARTIST` | `ARTIST` | `©ART` / `©art` | `IART` | `AUTH` | `WM/AUTHOR` |
| `albumArtist` | `TPE2` | — | `ALBUMARTIST` | `ALBUMARTIST` / `ALBUM ARTIST` | `aART` | — | — | `WM/AlbumArtist` |
| `album` | `TALB` | `ALB` (offset 63) | `ALBUM` | `ALBUM` | `©alb` | `IPRD` | — | `WM/AlbumTitle` |
| `composer` | `TCOM` | — | `COMPOSER` | `COMPOSER` | `©wrt` | `IMUS` | — | `WM/Composer` |
| `conductor` | `TPE3` | — | `CONDUCTOR` | `CONDUCTOR` | `©con` | — | — | `WM/Conductor` |
| `producer` | `TIPL` (v2.4) / `IPLS` (v2.3) — the `producer` role in the involved-people list | — | `PRODUCER` | `PRODUCER` | `----:PRODUCER` (freeform) | — | — | `WM/Producer` |
| `lyricist` | `TEXT` | — | `LYRICIST` | `LYRICIST` | — | — | — | `WM/Writer` |
| `publisher` | `TPUB` | — | `PUBLISHER` | `PUBLISHER` | `©pub` / `publ` | — | — | `WM/Publisher` |
| `copyright` | `TCOP` | — | `COPYRIGHT` | `COPYRIGHT` | `cprt` | `ICOP` | `(c) ` | `WM/COPYRIGHT` |
| `comment` | `COMM` | `COM` (offset 97; 28 bytes for ID3v1.1) | `COMMENT` | `COMMENT` | `©cmt` | `ICMT` | `ANNO` (multiple chunks joined with newline) | `WM/DESCRIPTION` |
| `genre` | `TCON` | `genre` (1-byte index) | `GENRE` | `GENRE` | `©gen` / `gnre` | `IGNR` | — | `WM/Genre` |
| `group` | `TIT1` | — | — | — | `©grp` | — | — | `WM/ContentGroupDescription` |
| `description` | `TDES` | — | `DESCRIPTION` | `DESCRIPTION` | `desc` / `©des` / `ldes` | — | — | `WM/SubTitleDescription` |
| `language` | `TLAN` | — | `LANGUAGE` | `LANGUAGE` | — | `ILNG` | — | `WM/Language` |
| `isrc` | `TSRC` | — | `ISRC` | `ISRC` | `©isr` | — | — | `WM/ISRC` |
| `productId` | — | — | `CATALOGNUMBER` / `PRODUCTNUMBER` | `CATALOGNUMBER` | `prID` | — | — | — |
| `year` | `TYER` | `year` (offset 93, 4 bytes) | leading 4 chars of `DATE` | `YEAR` | leading 4 chars of `©day` | leading 4 chars of `ICRD` | — | `WM/Year` |
| `recordingDate` | `TDRC` | — | `DATE` (full text) | `RECORDDATE` | `©day` (full text) | `ICRD` (full text) | — | — |
| `originalReleaseDate` | `TDOR` | — | `ORIGINALDATE` | `ORIGINALDATE` | — | — | — | — |
| `publishingDate` | `TDRL` | — | `RELEASEDATE` | `RELEASEDATE` | `rldt` | — | — | — |
| `trackNumber` | `TRCK` (`X[/Y]`) | byte 126 (ID3v1.1) | `TRACKNUMBER` (`X[/Y]`) | `TRACK` / `TRACKNUMBER` (`X[/Y]`) | `trkn` (number) | `TRCK` / `IPRT` / `ITRK` | — | `WM/TrackNumber` (`X[/Y]`) |
| `trackTotal` | `Y` part of `TRCK` | — | `TRACKTOTAL` / `TOTALTRACKS` / `Y` part of `TRACKNUMBER` | `TRACKTOTAL` / `TOTALTRACKS` / `Y` part of `TRACKNUMBER` | `trkn` (total) | — | — | `Y` part of `WM/TrackNumber` |
| `discNumber` | `TPOS` (`X[/Y]`) | — | `DISCNUMBER` (`X[/Y]`) | `DISC` / `DISCNUMBER` (`X[/Y]`) | `disk` (number) | — | — | `WM/PartOfSet` (`X[/Y]`) |
| `discTotal` | `Y` part of `TPOS` | — | `DISCTOTAL` / `TOTALDISCS` / `Y` part of `DISCNUMBER` | `DISCTOTAL` / `TOTALDISCS` / `Y` part of `DISCNUMBER` | `disk` (total) | — | — | `Y` part of `WM/PartOfSet` |
| `bpm` | `TBPM` | — | `BPM` | `BPM` | `tmpo` | — | — | `WM/BeatsPerMinute` |
| `rating` | `POPM` (rating byte 0–255, Windows / MediaMonkey half-star convention) | — | `RATING` (0–100; 0–5 stars also accepted on read) | `RATING` / `PREFERENCE` (0–100; 0–5 stars also accepted on read) | `rtng` (0–100, normalized to `[0, 1]`) | — | — | `WM/SharedUserRating` (0–99, normalized to `[0, 1]`) |

## Notes

### ID3v2

- `producer` has no standalone text frame; it lives as a role/name pair inside the involved-people list (`TIPL` for v2.4, `IPLS` for v2.3, and v2.2 `IPL` is upgraded to `TIPL` at parse time). Role names are matched case-insensitively on read, and the writer emits the lower-case `producer` role.
- On write, only the `producer` entries in the involved-people frame are replaced — other roles stored in the same frame (engineer, mixer, ...) are preserved. Setting `producer` to `""` removes the role; the frame itself is dropped when no entries remain.
- `rating` comes from the first `POPM` frame. The rating byte follows the de facto Windows Explorer / MediaMonkey / MusicBee convention (same as ATL.NET): `1` / `64` / `128` / `196` / `255` for 1–5 stars and `13` / `54` / `118` / `186` / `242` for half stars; on read, `1`–`5` is a star count and `6`–`10` a 0–10 scale, and other values snap to the nearest half star. On write the normalized value is snapped to the nearest half star. The existing frame's e-mail and play counter are kept; a new frame uses the e-mail `Windows Media Player 9 Series`.

### ID3v1 / ID3v1.1

- ID3v1.1 takes byte 127 as `trackNumber` when byte 126 is `0x00`, shortening the trailing comment field to 28 bytes.
- The `genre` byte resolves only the original 80 entries from the fixed table; any other index returns `undefined`.
- The `year` field is a 4-byte string. Empty / non-numeric values are not written to `tag.year`.

### Vorbis Comment / APE

- `TRACKNUMBER` (`DISCNUMBER`) accepts both `"X"` and `"X/Y"` form; the `/Y` portion populates `trackTotal` (`discTotal`).
- For multi-value entries (the same key appearing more than once), **the first value wins**, because `TagData` is a single-value model.
- Unrecognised keys never reach `TagData`, but the writer round-trips them via the original tag block.
- `RATING` (APE: `RATING` / `PREFERENCE`) is written as a 0–100 integer (`Math.round(rating * 100)`). On read, values of 5 or less are treated as a 0–5 star count (fractional stars allowed, e.g. `2.5`) and larger values as a percentage clamped to 100, matching ATL.NET.

### MP4 / iTunes atoms

- `©lyr` (lyrics) does not flow into `TagData`; the Phase 9 logic puts it under `Track.lyrics` instead.
- `gnre` is the 1-based ID3v1 genre index. When both `©gen` (text) and `gnre` are present, the value seen later in the read order wins.
- `covr` flows into `Track.pictures` (Phase 9), never into `TagData`.

### RIFF (WAV) / AIFF native

- Only the recognised `LIST INFO` keys reach `TagData`. Unknown INFO keys are not yet exposed via `Track.additionalFields`, but the writer preserves them by reading from the original chunk payload.
- AIFF allows multiple `ANNO` chunks; they are joined with newlines (`\n`) into a single `comment`.

### WMA / ASF

- The four Content Description fields (`title` / `author` / `copyright` / `description`) take precedence over their Extended Content Description counterparts (Content Description wins on conflict). This matches the behaviour of Windows Media Player and ATL.NET.
- `WM/SharedUserRating` is a 0–99 integer that is normalized into `[0, 1]` before landing on `rating`.

## Chapters

`Track.chapters` (`ChapterInfo[]`) is read and written in the formats below. WMA and APE cannot carry chapters; `getChapterSupport(format)` reports the same information at run time.

| `ChapterInfo` field | ID3v2 (MP3 / WAV / AIFF) | MP4 — Nero (`moov.udta.chpl`) | MP4 — QuickTime (chapter text track) | Vorbis Comment (FLAC / Ogg Vorbis / Opus) |
| --- | --- | --- | --- | --- |
| `startMs` | `CHAP` start time | start time (100 ns units) | sample start (the first chapter is read back at 0) | `CHAPTER<nnn>` (`HH:MM:SS.mmm`) |
| `endMs` | `CHAP` end time | — (filled in on read) | sample duration | — (filled in on read) |
| `title` | `TIT2` sub-frame | title (up to 255 bytes) | text sample | `CHAPTER<nnn>NAME` |
| `url` | `WXXX` sub-frame | — | — | `CHAPTER<nnn>URL` |
| `picture` | `APIC` sub-frame | — | — (pictures already in the file are protected, see below) | — |
| `subChapters` | — (flattened) | — (flattened) | — (flattened) | — (flattened) |
| `id` | Element ID (kept) | generated (`chp1`, `chp2`, ...) | generated (`chp1`, `chp2`, ...) | the number in the key (`CHAPTER001` → `"001"`) |
| Count limit | 255 | 255 | none (10,000 on read) | 999 |

### Notes on chapters

- Fields marked `—` are dropped on write without an error. A missing `endMs` is filled in on read from the start of the next chapter, and from the track duration for the last one.
- **MP4** always writes both forms. On read the QuickTime form wins, unless the Nero list holds more chapters. When the two disagree a `Warning` (`mp4-chapter-mismatch`) names the form that was used. M4B files resolve to `mp4` / `m4a` and take the same path.
- **MP4 chapter pictures** are not read. A chapter picture track is a track of still images (`jpeg` or `png ` sample entries) that a `chap` reference lists. A file that has a chapter picture track gets the `Warning` `mp4-chapter-pictures`, and replacing its chapters throws `MmeError` (`chapter-pictures-present`) unless `overwriteChapterPictures: true` is passed, because the rewrite removes the pictures.
- **Vorbis Comment** keys match `^CHAPTER(\d{1,3})(NAME|URL)?$` (case-insensitive). Numbers starting at 000 are accepted on read; the writer renumbers from 001. Times accept `HH:MM:SS.mmm`, `MM:SS.mmm` and `,` as the decimal separator; the writer always emits `HH:MM:SS.mmm`. Chapters equal to the ones the file already reads as are not rewritten, so the existing entries stay as they are.
- **ID3v2** writes every chapter as a `CHAP` frame, listed in one top-level `CTOC`, in the order given. That `CTOC` holds at most 255 entries; chapters past it are not written. A tag with nested `CTOC` frames is read as a flat list of its chapters, in table-of-contents order.
- A hierarchy (`subChapters`) keeps only its leaf chapters on write, in every format. `subChapters` is never set on read.
- Chapters equal to the ones the file already reads as are not rewritten, in every format. Saving a loaded `Track` after editing something else therefore keeps nested `CTOC` frames written by other tools. The byte offsets of a kept `CHAP` are set to unused (`0xFFFFFFFF`), because a rewrite moves the audio; players then seek by time. When an ID3v2 tag is written as another version (an MP3 with a v2.4 tag is written as v2.3 by default), the frames embedded in a kept `CHAP` / `CTOC` are re-encoded for that version, because their headers differ; the table of contents and the number of chapters stay as they are. The same holds when `chapters` is omitted.
- Omitting `WriteOptions.chapters` leaves the chapters in the file untouched in every format, including chapters written by other tools.

## Fields not mapped to TagData

- `Track.pictures` (`PictureInfo[]`) — APIC (ID3v2), METADATA_BLOCK_PICTURE (Vorbis Comment), `covr` (MP4), APIC inside the WAV `id3 ` chunk, etc.
- `Track.chapters` (`ChapterInfo[]`) — `CHAP` / `CTOC` (ID3v2), Nero `chpl` and the QuickTime chapter track (MP4), `CHAPTERxxx` (Vorbis Comment). See [Chapters](#chapters).
- `Track.lyrics` (`LyricsInfo`) — `USLT` / `SYLT` (ID3v2). Vorbis Comment `LYRICS` is planned for a future release.
- `Track.additionalFields` (`Record<string, string>`) — format-native fields that do not belong in the `TagData` namespace.
- `Track.warnings` (`Warning[]`) — non-fatal diagnostics raised for partial corruption or unsupported features.

These live alongside `TagData` on `Track` as independent fields.
