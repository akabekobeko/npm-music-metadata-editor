import { Buffer } from "node:buffer";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { ITUNES_HDLR_PAYLOAD, ItunesDataType } from "../../src/formats/mp4/constants.js";
import { writeIlst } from "../../src/formats/mp4/itunes/writeIlst/writeIlst.js";
import type { ItunesAtom } from "../../src/formats/mp4/types.js";

/**
 * Build a single atom (`size + type + payload`).
 *
 * @param type - 4-character atom type (Latin-1).
 * @param payload - Atom payload bytes.
 * @returns The encoded box including its 8-byte header.
 */
const atom = (type: string, payload: Uint8Array | Buffer = Buffer.alloc(0)): Buffer => {
  const out = Buffer.alloc(8 + payload.length);
  out.writeUInt32BE(out.length, 0);
  out.write(type, 4, 4, "latin1");
  Buffer.from(payload).copy(out, 8);
  return out;
};

/** Concatenate one or more buffers. */
const join_ = (...parts: (Uint8Array | Buffer)[]): Buffer =>
  Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));

/**
 * Build a minimal `ftyp` atom with the given major brand and a few
 * compatible brands. The resulting box is 8 (header) + 8 + 8 = 24 bytes.
 */
const buildFtyp = (majorBrand: string): Buffer => {
  const payload = Buffer.alloc(8 + 4 * 2);
  payload.write(majorBrand, 0, 4, "latin1");
  payload.writeUInt32BE(0, 4); // minor_version
  payload.write("isom", 8, 4, "latin1");
  payload.write("mp42", 12, 4, "latin1");
  return atom("ftyp", payload);
};

/**
 * Build the contents of the `mvhd` atom (movie header).
 *
 * Uses version 0 with a timescale of 600. The audio data inside mdat is dummy
 * bytes, so the duration is whatever the fixture wants to claim.
 *
 * @param durationMs - Movie duration in milliseconds (0 leaves it unknown).
 * @param nextTrackId - Value of `next_track_ID`.
 */
const buildMvhd = (durationMs = 0, nextTrackId = 2): Buffer => {
  const payload = Buffer.alloc(100);
  // version + flags
  payload.writeUInt32BE(0, 0);
  // creation_time + modification_time
  payload.writeUInt32BE(0, 4);
  payload.writeUInt32BE(0, 8);
  // timescale = 600
  payload.writeUInt32BE(600, 12);
  // duration, in timescale ticks
  payload.writeUInt32BE((durationMs * 600) / 1000, 16);
  // rate = 1.0 (16.16 fixed)
  payload.writeUInt32BE(0x00010000, 20);
  // volume = 1.0 (8.8 fixed)
  payload.writeUInt16BE(0x0100, 24);
  // reserved (10 bytes) zero
  // matrix (36 bytes) — identity
  let pos = 36;
  payload.writeUInt32BE(0x00010000, pos);
  pos += 4 * 3;
  payload.writeUInt32BE(0x00010000, pos);
  pos += 4 * 3;
  payload.writeUInt32BE(0x40000000, pos);
  // pre_defined (24 bytes) zero
  // next_track_ID
  payload.writeUInt32BE(nextTrackId, 96);
  return atom("mvhd", payload);
};

/**
 * Build a stub `tkhd` (track header) — version 0, 92 bytes including header.
 *
 * @param trackId - Value of `track_ID`.
 */
const buildTkhd = (trackId = 1): Buffer => {
  const payload = Buffer.alloc(84);
  // version + flags = 0x000007 (track_enabled | in_movie | in_preview)
  payload.writeUInt32BE(0x00000007, 0);
  // creation_time + modification_time
  payload.writeUInt32BE(0, 4);
  payload.writeUInt32BE(0, 8);
  // track_ID
  payload.writeUInt32BE(trackId, 12);
  // reserved
  payload.writeUInt32BE(0, 16);
  // duration = 0
  payload.writeUInt32BE(0, 20);
  // reserved (8) + layer (2) + alternate_group (2) zero
  // volume = 1.0
  payload.writeUInt16BE(0x0100, 36);
  // reserved (2)
  // matrix (36 bytes) identity
  let pos = 40;
  payload.writeUInt32BE(0x00010000, pos);
  pos += 4 * 3;
  payload.writeUInt32BE(0x00010000, pos);
  pos += 4 * 3;
  payload.writeUInt32BE(0x40000000, pos);
  // width / height (0)
  return atom("tkhd", payload);
};

/**
 * Build a stub `mdhd` (media header) — version 0.
 *
 * @param timescale - Ticks per second.
 * @param duration - Media duration in ticks.
 */
const buildMdhd = (timescale = 44100, duration = 0): Buffer => {
  const payload = Buffer.alloc(24);
  payload.writeUInt32BE(0, 0); // version + flags
  payload.writeUInt32BE(0, 4); // creation_time
  payload.writeUInt32BE(0, 8); // modification_time
  payload.writeUInt32BE(timescale, 12);
  payload.writeUInt32BE(duration, 16);
  // language = "und" packed into 15 bits + reserved
  payload.writeUInt16BE(0x55c4, 20);
  // pre_defined = 0
  return atom("mdhd", payload);
};

/**
 * Build a track-level `hdlr` atom.
 *
 * @param handlerType - 4-character handler type (`soun`, `text`, `vide`).
 * @param handlerName - Human-readable name, without the terminating NUL.
 */
const buildHdlr = (handlerType = "soun", handlerName = "SoundHandler"): Buffer => {
  const name = Buffer.from(`${handlerName}\0`, "latin1");
  const payload = Buffer.alloc(24 + name.length);
  payload.writeUInt32BE(0, 0); // version + flags
  payload.writeUInt32BE(0, 4); // pre_defined
  payload.write(handlerType, 8, 4, "latin1");
  // 12 bytes reserved
  name.copy(payload, 24);
  return atom("hdlr", payload);
};

/** Build a stub `smhd` (sound media header). */
const buildSmhd = (): Buffer => {
  const payload = Buffer.alloc(8);
  // version + flags = 0
  payload.writeUInt32BE(0, 0);
  // balance + reserved = 0
  return atom("smhd", payload);
};

/** Build a stub `dinf/dref` with one self-contained `url ` entry. */
const buildDinf = (): Buffer => {
  const url = atom(
    "url ",
    Buffer.from([0x00, 0x00, 0x00, 0x01]), // version 0, flags = self-contained
  );
  const drefPayload = Buffer.alloc(8 + url.length);
  drefPayload.writeUInt32BE(0, 0); // version + flags
  drefPayload.writeUInt32BE(1, 4); // entry_count
  url.copy(drefPayload, 8);
  const dref = atom("dref", drefPayload);
  return atom("dinf", dref);
};

/** Build a stub `stsd` (sample description box) with one minimal mp4a entry. */
const buildStsd = (): Buffer => {
  // 8 bytes version+flags + entry_count
  const sampleEntryHeader = Buffer.alloc(28);
  // 6 bytes reserved + 2 bytes data_reference_index
  sampleEntryHeader.writeUInt16BE(1, 6);
  // 8 bytes reserved + 2 bytes channel_count + 2 bytes sample_size + 4 bytes pre_defined+reserved + 4 bytes sample_rate
  sampleEntryHeader.writeUInt16BE(2, 16); // channels
  sampleEntryHeader.writeUInt16BE(16, 18); // bits per sample
  sampleEntryHeader.writeUInt32BE(44100 * 0x10000, 24); // sample rate (16.16)
  const mp4a = atom("mp4a", sampleEntryHeader);

  const stsdPayload = Buffer.alloc(8 + mp4a.length);
  stsdPayload.writeUInt32BE(0, 0); // version + flags
  stsdPayload.writeUInt32BE(1, 4); // entry_count
  mp4a.copy(stsdPayload, 8);
  return atom("stsd", stsdPayload);
};

/** Build an empty `stts` (time-to-sample). */
const buildStts = (): Buffer => {
  const payload = Buffer.alloc(8);
  // version+flags = 0, entry_count = 0
  return atom("stts", payload);
};

/** Build an empty `stsc` (sample-to-chunk). */
const buildStsc = (): Buffer => {
  const payload = Buffer.alloc(8);
  return atom("stsc", payload);
};

/** Build a `stsz` with `sample_size = 0`, `sample_count = 0` (no entries). */
const buildStsz = (): Buffer => {
  const payload = Buffer.alloc(12);
  // version+flags = 0, sample_size = 0, sample_count = 0
  return atom("stsz", payload);
};

/**
 * Build a chunk offset table: `stco` (32-bit) or `co64` (64-bit).
 *
 * @param offsets - Absolute file offset of each chunk.
 * @param wide - `true` to write `co64`.
 */
const buildChunkOffsets = (offsets: readonly number[], wide = false): Buffer => {
  const width = wide ? 8 : 4;
  const payload = Buffer.alloc(8 + offsets.length * width);
  payload.writeUInt32BE(0, 0); // version + flags
  payload.writeUInt32BE(offsets.length, 4); // entry_count
  offsets.forEach((offset, index) => {
    if (wide) {
      payload.writeBigUInt64BE(BigInt(offset), 8 + index * width);
    } else {
      payload.writeUInt32BE(offset, 8 + index * width);
    }
  });

  return atom(wide ? "co64" : "stco", payload);
};

/** One chapter of a fixture. */
type ChapterSpec = {
  /** Start time in milliseconds. */
  startMs: number;
  /** Title (UTF-8). */
  title: string;
};

/** Nero chapters (`moov.udta.chpl`) of a fixture. */
type NeroSpec = {
  /** `chpl` version: 1 adds four unknown bytes before the chapter count. */
  version: 0 | 1;
  /** Chapters in file order. */
  chapters: readonly ChapterSpec[];
};

/** QuickTime chapters (chapter text track) of a fixture. */
type QuickTimeSpec = {
  /** Chapters in file order. The first one should start at 0: the format cannot say otherwise. */
  chapters: readonly ChapterSpec[];
  /** Write the text track's chunk offsets as `co64`. */
  wideOffsets?: boolean;
  /** Append the `encd` atom (UTF-8 marker) to every text sample. */
  withEncd?: boolean;
  /** Add a chapter picture track (`jpeg` samples) next to the text track. */
  withPictures?: boolean;
  /** Put the text track before the audio track that references it. */
  titleTrackFirst?: boolean;
  /** Make `stts` declare far more entries than it holds. */
  brokenStts?: boolean;
};

/** `track_ID` of the audio track. */
const AUDIO_TRACK_ID = 1;
/** `track_ID` of the chapter text track. */
const TEXT_TRACK_ID = 2;
/** `track_ID` of the chapter picture track. */
const PICTURE_TRACK_ID = 3;
/** Timescale of the chapter tracks: one tick per millisecond. */
const CHAPTER_TIMESCALE = 1000;

/** `encd` atom that follows a text sample's title to mark it as UTF-8. */
const ENCD: Buffer = Buffer.from("0000000c656e636400000100", "hex");

/** Bytes standing in for one chapter picture (SOI + EOI markers; never decoded). */
const PICTURE_SAMPLE: Buffer = Buffer.from("ffd8ffd9", "hex");

/**
 * Build the `chpl` atom: version + flags, four unknown bytes when the version
 * is not 0, a one-byte count, then `u64 start (100 ns) + u8 length + title`.
 */
const buildChpl = ({ version, chapters }: NeroSpec): Buffer => {
  const head = Buffer.alloc(version === 0 ? 5 : 9);
  head.writeUInt8(version, 0);
  head.writeUInt8(chapters.length, head.length - 1);
  const entries = chapters.map(({ startMs, title }) => {
    const text = Buffer.from(title, "utf8");
    const entry = Buffer.alloc(9 + text.length);
    entry.writeBigUInt64BE(BigInt(startMs) * 10_000n, 0);
    entry.writeUInt8(text.length, 8);
    text.copy(entry, 9);
    return entry;
  });
  return atom("chpl", join_(head, ...entries));
};

/**
 * Build one text sample per chapter: a u16 byte length, the UTF-8 title and,
 * optionally, the `encd` atom.
 */
const buildTextSamples = ({ chapters, withEncd }: QuickTimeSpec): Buffer[] =>
  chapters.map(({ title }) => {
    const text = Buffer.from(title, "utf8");
    const length = Buffer.alloc(2);
    length.writeUInt16BE(text.length, 0);
    return join_(length, text, withEncd === true ? ENCD : Buffer.alloc(0));
  });

/**
 * Length of each chapter in milliseconds: up to the next chapter, the last
 * one up to the end of the movie.
 */
const chapterDurations = (chapters: readonly ChapterSpec[], durationMs: number): number[] =>
  chapters.map((chapter, index) => (chapters[index + 1]?.startMs ?? durationMs) - chapter.startMs);

/**
 * Build a sample table whose samples all sit in one chunk.
 *
 * `brokenStts` rewrites the `stts` entry count to a value its payload cannot
 * hold, which readers must reject.
 */
const buildChapterStbl = (args: {
  sampleEntry: Buffer;
  durations: readonly number[];
  sizes: readonly number[];
  chunkOffset: number;
  wideOffsets?: boolean;
  brokenStts?: boolean;
}): Buffer => {
  const stsd = Buffer.alloc(8 + args.sampleEntry.length);
  stsd.writeUInt32BE(1, 4); // entry_count
  args.sampleEntry.copy(stsd, 8);

  const stts = Buffer.alloc(8 + args.durations.length * 8);
  stts.writeUInt32BE(args.brokenStts === true ? 0x00ffffff : args.durations.length, 4);
  args.durations.forEach((duration, index) => {
    stts.writeUInt32BE(1, 8 + index * 8); // sample_count
    stts.writeUInt32BE(duration, 12 + index * 8); // sample_delta
  });

  const stsc = Buffer.alloc(8 + 12);
  stsc.writeUInt32BE(1, 4); // entry_count
  stsc.writeUInt32BE(1, 8); // first_chunk
  stsc.writeUInt32BE(args.sizes.length, 12); // samples_per_chunk
  stsc.writeUInt32BE(1, 16); // sample_description_index

  const stsz = Buffer.alloc(12 + args.sizes.length * 4);
  stsz.writeUInt32BE(args.sizes.length, 8); // sample_count (sample_size = 0: sizes follow)
  args.sizes.forEach((size, index) => {
    stsz.writeUInt32BE(size, 12 + index * 4);
  });

  return atom(
    "stbl",
    join_(
      atom("stsd", stsd),
      atom("stts", stts),
      atom("stsc", stsc),
      atom("stsz", stsz),
      buildChunkOffsets([args.chunkOffset], args.wideOffsets),
    ),
  );
};

/**
 * Build a sample entry: 6 reserved bytes, `data_reference_index = 1`, then
 * `bodySize` zero bytes standing in for the format-specific description.
 */
const buildSampleEntry = (type: string, bodySize: number): Buffer => {
  const payload = Buffer.alloc(8 + bodySize);
  payload.writeUInt16BE(1, 6);
  return atom(type, payload);
};

/** Build the chapter text track (handler `text`, sample entry `text`). */
const buildTextTrak = (args: {
  spec: QuickTimeSpec;
  durations: readonly number[];
  sizes: readonly number[];
  chunkOffset: number;
}): Buffer => {
  const total = args.durations.reduce((sum, duration) => sum + duration, 0);
  const gmhd = atom("gmhd", join_(atom("gmin", Buffer.alloc(16)), atom("text", Buffer.alloc(36))));
  const stbl = buildChapterStbl({
    sampleEntry: buildSampleEntry("text", 51),
    durations: args.durations,
    sizes: args.sizes,
    chunkOffset: args.chunkOffset,
    wideOffsets: args.spec.wideOffsets,
    brokenStts: args.spec.brokenStts,
  });
  const mdia = atom(
    "mdia",
    join_(
      buildMdhd(CHAPTER_TIMESCALE, total),
      buildHdlr("text", "ChapterHandler"),
      atom("minf", join_(gmhd, buildDinf(), stbl)),
    ),
  );
  return atom("trak", join_(buildTkhd(TEXT_TRACK_ID), mdia));
};

/** Build the chapter picture track (handler `vide`, sample entry `jpeg`). */
const buildPictureTrak = (args: { durations: readonly number[]; chunkOffset: number }): Buffer => {
  const total = args.durations.reduce((sum, duration) => sum + duration, 0);
  const stbl = buildChapterStbl({
    sampleEntry: buildSampleEntry("jpeg", 70),
    durations: args.durations,
    sizes: args.durations.map(() => PICTURE_SAMPLE.length),
    chunkOffset: args.chunkOffset,
  });
  const mdia = atom(
    "mdia",
    join_(
      buildMdhd(CHAPTER_TIMESCALE, total),
      buildHdlr("vide", "VideoHandler"),
      atom(
        "minf",
        join_(atom("vmhd", Buffer.from([0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0])), buildDinf(), stbl),
      ),
    ),
  );
  return atom("trak", join_(buildTkhd(PICTURE_TRACK_ID), mdia));
};

/**
 * Build the `udta` block: `meta/ilst` carrying the requested iTunes metadata,
 * followed by `chpl` when the fixture has Nero chapters.
 */
const buildUdta = (atoms: readonly ItunesAtom[], nero?: NeroSpec): Buffer => {
  const ilstPayload = writeIlst(atoms);
  const ilst = atom("ilst", ilstPayload);
  const hdlr = atom("hdlr", ITUNES_HDLR_PAYLOAD);
  const versionFlags = Buffer.alloc(4);
  const meta = atom("meta", join_(versionFlags, hdlr, ilst));
  return atom("udta", nero === undefined ? meta : join_(meta, buildChpl(nero)));
};

/** Everything that decides the bytes of one fixture. */
type FixtureArgs = {
  /** Major brand written to `ftyp`. */
  brand: string;
  /** iTunes metadata atoms for `ilst`. */
  itunes: readonly ItunesAtom[];
  /** Dummy audio payload; four zero bytes when omitted. */
  audioBytes?: Uint8Array;
  /** Movie duration in milliseconds (0 or omitted leaves it unknown). */
  durationMs?: number;
  /** Nero chapters to embed. */
  nero?: NeroSpec;
  /** QuickTime chapters to embed. */
  quickTime?: QuickTimeSpec;
  /** Put `moov` after `mdat` instead of before it. */
  moovLast?: boolean;
};

/**
 * Build the bytes of one fixture.
 *
 * The file is `ftyp + moov + mdat` (or `ftyp + mdat + moov` with `moovLast`).
 * `mdat` holds the audio bytes, then the chapter text samples, then the
 * chapter picture samples. Chunk offsets are absolute, and the size of `moov`
 * does not depend on their values, so `moov` is built once to learn its size
 * and once more with the real offsets.
 */
const buildFixture = (args: FixtureArgs): Uint8Array => {
  const ftyp = buildFtyp(args.brand);
  const audioBytes = Buffer.from(args.audioBytes ?? new Uint8Array([0x00, 0x00, 0x00, 0x00]));
  const durationMs = args.durationMs ?? 0;
  const quickTime = args.quickTime;
  const textSamples = quickTime === undefined ? [] : buildTextSamples(quickTime);
  const durations = quickTime === undefined ? [] : chapterDurations(quickTime.chapters, durationMs);
  const withPictures = quickTime?.withPictures === true;
  const pictureSamples = withPictures ? durations.map(() => PICTURE_SAMPLE) : [];
  const mdat = atom("mdat", join_(audioBytes, ...textSamples, ...pictureSamples));

  /** Build `moov` for an `mdat` payload that starts at `mdatPayloadOffset`. */
  const buildMoov = (mdatPayloadOffset: number): Buffer => {
    const textOffset = mdatPayloadOffset + audioBytes.length;
    const pictureOffset = textOffset + textSamples.reduce((sum, sample) => sum + sample.length, 0);

    const stbl = atom(
      "stbl",
      join_(
        buildStsd(),
        buildStts(),
        buildStsc(),
        buildStsz(),
        buildChunkOffsets([mdatPayloadOffset]),
      ),
    );
    const minf = atom("minf", join_(buildSmhd(), buildDinf(), stbl));
    const mdia = atom("mdia", join_(buildMdhd(), buildHdlr(), minf));
    const chapterTrackIds = [TEXT_TRACK_ID, ...(withPictures ? [PICTURE_TRACK_ID] : [])];
    const tref =
      quickTime === undefined
        ? Buffer.alloc(0)
        : atom(
            "tref",
            atom(
              "chap",
              join_(
                ...chapterTrackIds.map((id) => {
                  const bytes = Buffer.alloc(4);
                  bytes.writeUInt32BE(id, 0);
                  return bytes;
                }),
              ),
            ),
          );
    const audioTrak = atom("trak", join_(buildTkhd(AUDIO_TRACK_ID), tref, mdia));

    const textTrak =
      quickTime === undefined
        ? Buffer.alloc(0)
        : buildTextTrak({
            spec: quickTime,
            durations,
            sizes: textSamples.map((sample) => sample.length),
            chunkOffset: textOffset,
          });
    const pictureTrak = withPictures
      ? buildPictureTrak({ durations, chunkOffset: pictureOffset })
      : Buffer.alloc(0);
    const traks =
      quickTime?.titleTrackFirst === true
        ? [textTrak, audioTrak, pictureTrak]
        : [audioTrak, textTrak, pictureTrak];

    const nextTrackId = quickTime === undefined ? 2 : withPictures ? 4 : 3;
    return atom(
      "moov",
      join_(buildMvhd(durationMs, nextTrackId), ...traks, buildUdta(args.itunes, args.nero)),
    );
  };

  const moovSize = buildMoov(0).length;
  const mdatOffset = args.moovLast === true ? ftyp.length : ftyp.length + moovSize;
  const moov = buildMoov(mdatOffset + 8); // skip the mdat header
  const out = args.moovLast === true ? join_(ftyp, mdat, moov) : join_(ftyp, moov, mdat);
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
};

/** A minimal blue PNG used as the dummy picture payload (1×1 px). */
const BLUE_PNG: Uint8Array = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108020000009077533" +
    "de0000000c4944415478da6360000200000005000147bd31070000000049454e44ae426082",
  "hex",
);

/** Path to the directory we write fixtures into. */
const FIXTURES_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../tests/fixtures/mp4");

/** Encode a simple UTF-8 `data` value for an `ItunesAtom`. */
const utf8 = (text: string): ItunesAtom["values"][number] => ({
  typeIndicator: ItunesDataType.Utf8,
  locale: 0,
  data: new Uint8Array(Buffer.from(text, "utf8")),
});

/** Encode a `trkn`-style number+total payload. */
const trkn = (number: number, total: number): ItunesAtom["values"][number] => {
  const buf = Buffer.alloc(8);
  buf.writeUInt16BE(0, 0);
  buf.writeUInt16BE(number, 2);
  buf.writeUInt16BE(total, 4);
  return { typeIndicator: ItunesDataType.Implicit, locale: 0, data: new Uint8Array(buf) };
};

/** Encode a PNG `data` value for the `covr` atom. */
const png = (data: Uint8Array): ItunesAtom["values"][number] => ({
  typeIndicator: ItunesDataType.Png,
  locale: 0,
  data,
});

/** Chapters shared by the chapter fixtures; the last title is multi-byte UTF-8. */
const CHAPTERS: readonly ChapterSpec[] = [
  { startMs: 0, title: "Intro" },
  { startMs: 15_000, title: "Creating a new production" },
  { startMs: 111_500, title: "終章 Outro" },
];

/** Movie duration claimed by the chapter fixtures, in milliseconds. */
const CHAPTER_FIXTURE_DURATION_MS = 180_000;

/**
 * Build a chapter fixture: the shared duration plus a title naming the variant.
 */
const buildChapterFixture = (
  title: string,
  args: Omit<FixtureArgs, "itunes" | "durationMs" | "brand"> & { brand?: string },
): Uint8Array =>
  buildFixture({
    brand: "M4A ",
    ...args,
    itunes: [{ name: "©nam", values: [utf8(title)] }],
    durationMs: CHAPTER_FIXTURE_DURATION_MS,
  });

type FixtureSpec = {
  filename: string;
  bytes: Uint8Array;
  description: string;
};

const FIXTURES: readonly FixtureSpec[] = [
  {
    filename: "basic.m4a",
    description: "M4A with iTunes metadata (©nam / ©ART / ©alb / trkn)",
    bytes: buildFixture({
      brand: "M4A ",
      itunes: [
        { name: "©nam", values: [utf8("MP4 basic")] },
        { name: "©ART", values: [utf8("Tester")] },
        { name: "©alb", values: [utf8("Phase4 Album")] },
        { name: "trkn", values: [trkn(2, 10)] },
        { name: "©day", values: [utf8("2026")] },
      ],
    }),
  },
  {
    filename: "with-picture.m4a",
    description: "M4A with iTunes metadata + an embedded PNG cover",
    bytes: buildFixture({
      brand: "M4A ",
      itunes: [
        { name: "©nam", values: [utf8("MP4 with picture")] },
        { name: "©ART", values: [utf8("Tester")] },
        { name: "covr", values: [png(BLUE_PNG)] },
      ],
    }),
  },
  {
    filename: "chapters-nero-v0.mp4",
    description: "MP4 (isom) with Nero chapters only, chpl version 0",
    bytes: buildChapterFixture("Nero v0", {
      brand: "isom",
      nero: { version: 0, chapters: CHAPTERS },
    }),
  },
  {
    filename: "chapters-nero-v1.m4a",
    description: "M4A with Nero chapters only, chpl version 1 (first chapter not at 0)",
    bytes: buildChapterFixture("Nero v1", {
      nero: {
        version: 1,
        chapters: [{ startMs: 1_050, title: "Late start" }, ...CHAPTERS.slice(1)],
      },
    }),
  },
  {
    filename: "chapters-quicktime.m4a",
    description: "M4A with QuickTime chapters only (text samples followed by encd)",
    bytes: buildChapterFixture("QuickTime", {
      quickTime: { chapters: CHAPTERS, withEncd: true },
    }),
  },
  {
    filename: "chapters-quicktime-co64.m4a",
    description: "M4A with QuickTime chapters whose chunk offsets are 64-bit (co64), no encd",
    bytes: buildChapterFixture("QuickTime co64", {
      quickTime: { chapters: CHAPTERS, wideOffsets: true },
    }),
  },
  {
    filename: "chapters-quicktime-moov-last.m4a",
    description: "M4A with QuickTime chapters, moov after mdat, text track before the audio track",
    bytes: buildChapterFixture("QuickTime moov last", {
      quickTime: { chapters: CHAPTERS, withEncd: true, titleTrackFirst: true },
      moovLast: true,
    }),
  },
  {
    filename: "chapters-quicktime-pictures.m4a",
    description: "M4A with QuickTime chapters plus a chapter picture track (jpeg)",
    bytes: buildChapterFixture("QuickTime pictures", {
      quickTime: { chapters: CHAPTERS, withEncd: true, withPictures: true },
    }),
  },
  {
    filename: "chapters-quicktime-broken.m4a",
    description: "M4A whose chapter text track has a broken sample table (stts entry count)",
    bytes: buildChapterFixture("QuickTime broken", {
      quickTime: { chapters: CHAPTERS, brokenStts: true },
    }),
  },
  {
    filename: "chapters-both.m4b",
    description: "M4B with the same chapters in both the Nero and the QuickTime form",
    bytes: buildChapterFixture("Both", {
      brand: "M4B ",
      nero: { version: 1, chapters: CHAPTERS },
      quickTime: { chapters: CHAPTERS, withEncd: true },
    }),
  },
  {
    filename: "chapters-both-mismatch.m4a",
    description: "M4A whose Nero form has one chapter more than its stale QuickTime form",
    bytes: buildChapterFixture("Both mismatch", {
      nero: {
        version: 1,
        chapters: [...CHAPTERS, { startMs: 150_000, title: "Bonus" }],
      },
      quickTime: { chapters: CHAPTERS, withEncd: true },
    }),
  },
];

const main = async (): Promise<void> => {
  await mkdir(FIXTURES_DIR, { recursive: true });
  for (const spec of FIXTURES) {
    const out = join(FIXTURES_DIR, spec.filename);
    await writeFile(out, spec.bytes);
    process.stdout.write(
      `wrote ${spec.filename} — ${spec.bytes.length} bytes (${spec.description})\n`,
    );
  }
};

await main();
