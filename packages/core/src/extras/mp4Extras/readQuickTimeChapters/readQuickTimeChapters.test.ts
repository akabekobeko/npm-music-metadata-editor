import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import { readQuickTimeChapters } from "./readQuickTimeChapters.js";

/** Build a single atom (`size + type + payload`). */
const atom = (type: string, ...parts: Uint8Array[]): Buffer => {
  const payload = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + payload.length, 0);
  head.write(type, 4, 4, "latin1");
  return Buffer.concat([head, payload]);
};

/** Encode big-endian u32 values. */
const u32 = (...values: number[]): Buffer => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => {
    out.writeUInt32BE(value, index * 4);
  });

  return out;
};

/** `encd` atom that some writers append to a text sample. */
const ENCD = Buffer.from("0000000c656e636400000100", "hex");

/** Build a text sample: u16 byte length, the text bytes, then anything trailing. */
const textSample = (text: string | Uint8Array, trailing: Uint8Array = Buffer.alloc(0)): Buffer => {
  const bytes = typeof text === "string" ? Buffer.from(text, "utf8") : Buffer.from(text);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(bytes.length, 0);
  return Buffer.concat([length, bytes, trailing]);
};

/** One track of a test file. Its samples go into `mdat` as a single chunk. */
type TrackSpec = {
  /** `track_ID`. */
  id: number;
  /** Handler type; `soun` when omitted. */
  handler?: string;
  /** Sample entry type; `mp4a` when omitted. */
  entry?: string;
  /** Timescale; 1000 when omitted, `null` to leave `mdhd` out. */
  timescale?: number | null;
  /** Track IDs for `tref` / `chap`. */
  chap?: number[];
  /** `[sample bytes, duration in ticks]` pairs. */
  samples?: [Uint8Array, number][];
  /** Leave `stbl` out. */
  noStbl?: boolean;
  /** Added to the chunk offset, to point the samples somewhere else. */
  offsetShift?: number;
};

/** Build one `trak` whose single chunk starts at `chunkOffset`. */
const trak = (spec: TrackSpec, chunkOffset: number): Buffer => {
  const samples = spec.samples ?? [];
  const stbl = atom(
    "stbl",
    atom("stsd", u32(0, 1), atom(spec.entry ?? "mp4a", Buffer.alloc(8))),
    atom("stts", u32(0, samples.length, ...samples.flatMap(([, duration]) => [1, duration]))),
    atom("stsc", u32(0, 1, 1, samples.length, 1)),
    atom("stsz", u32(0, 0, samples.length, ...samples.map(([bytes]) => bytes.length))),
    atom("stco", u32(0, 1, chunkOffset + (spec.offsetShift ?? 0))),
  );
  return atom(
    "trak",
    atom("tkhd", u32(0, 0, 0, spec.id, 0)),
    spec.chap === undefined ? Buffer.alloc(0) : atom("tref", atom("chap", u32(...spec.chap))),
    atom(
      "mdia",
      spec.timescale === null
        ? Buffer.alloc(0)
        : atom("mdhd", u32(0, 0, 0, spec.timescale ?? 1_000, 0)),
      atom("hdlr", u32(0, 0), Buffer.from(spec.handler ?? "soun", "latin1"), Buffer.alloc(12)),
      atom("minf", spec.noStbl === true ? Buffer.alloc(0) : stbl),
    ),
  );
};

/**
 * Build a file (`moov + mdat`, or `mdat + moov` with `moovLast`) and read its
 * QuickTime chapters. The size of `moov` does not depend on the chunk
 * offsets, so it is built once to measure and once with the real offsets.
 */
const read = (tracks: TrackSpec[], moovLast = false): ReturnType<typeof readQuickTimeChapters> => {
  const chunks = tracks.map((spec) => Buffer.concat((spec.samples ?? []).map(([bytes]) => bytes)));
  const mdat = atom("mdat", ...chunks);
  const moov = (mdatPayloadOffset: number): Buffer => {
    let offset = mdatPayloadOffset;
    return atom(
      "moov",
      ...tracks.map((spec, index) => {
        const built = trak(spec, offset);
        offset += (chunks[index] as Buffer).length;
        return built;
      }),
    );
  };
  const mdatOffset = moovLast ? 0 : moov(0).length;
  const built = moov(mdatOffset + 8);
  const source = moovLast ? Buffer.concat([mdat, built]) : Buffer.concat([built, mdat]);
  return readQuickTimeChapters(source, parseAtomTree(source));
};

/** An audio track (ID 1) that names track 2 as its chapter track. */
const AUDIO: TrackSpec = { id: 1, chap: [2], samples: [[Buffer.alloc(16), 1_024]] };

/** Build the chapter text track (ID 2) from `[sample bytes, duration]` pairs. */
const text = (samples: [Uint8Array, number][], extra: Partial<TrackSpec> = {}): TrackSpec => ({
  id: 2,
  handler: "text",
  entry: "text",
  samples,
  ...extra,
});

it("reads one chapter per text sample, with start and end from the durations", () => {
  const result = read([
    AUDIO,
    text([
      [textSample("Intro"), 15_000],
      [textSample("Middle"), 96_500],
      [textSample("終章"), 68_500],
    ]),
  ]);
  expect(result).toEqual({
    found: true,
    chapters: [
      { startMs: 0, endMs: 15_000, title: "Intro" },
      { startMs: 15_000, endMs: 111_500, title: "Middle" },
      { startMs: 111_500, endMs: 180_000, title: "終章" },
    ],
    warnings: [],
    pictureTrackIds: [],
  });
});

it("ignores the encd atom after a title, and reads titles without one", () => {
  const result = read([
    AUDIO,
    text([
      [textSample("With encd", ENCD), 1_000],
      [textSample("Without"), 1_000],
    ]),
  ]);
  expect(result.chapters.map((chapter) => chapter.title)).toEqual(["With encd", "Without"]);
});

it("converts ticks to milliseconds with the track's own timescale, rounding", () => {
  const result = read([
    AUDIO,
    text(
      [
        [textSample("a"), 50_230],
        [textSample("b"), 70_075],
      ],
      { timescale: 44_100 },
    ),
  ]);
  expect(result.chapters).toEqual([
    { startMs: 0, endMs: 1_139, title: "a" },
    { startMs: 1_139, endMs: 2_728, title: "b" },
  ]);
});

it("resolves a chapter track that sits before the track referring to it", () => {
  const result = read([text([[textSample("Early"), 500]]), AUDIO]);
  expect(result.chapters).toEqual([{ startMs: 0, endMs: 500, title: "Early" }]);
});

it("reads samples that precede moov in the file", () => {
  const result = read([AUDIO, text([[textSample("Front"), 500]])], true);
  expect(result.chapters).toEqual([{ startMs: 0, endMs: 500, title: "Front" }]);
});

it("uses the chap list of the first track that has one", () => {
  const result = read([
    { id: 1, chap: [3] },
    { id: 4, chap: [2] },
    text([[textSample("Second list"), 500]]),
    text([[textSample("First list"), 500]], { id: 3 }),
  ]);
  expect(result.chapters.map((chapter) => chapter.title)).toEqual(["First list"]);
});

it("takes the first listed track with the text handler as the title track", () => {
  const result = read([
    { id: 1, chap: [9, 5, 3, 2] },
    text([[textSample("Later text track"), 500]]),
    text([[textSample("First text track"), 500]], { id: 3 }),
    { id: 5, handler: "vide", entry: "avc1" },
  ]);
  expect(result.chapters.map((chapter) => chapter.title)).toEqual(["First text track"]);
});

it("decodes a title that starts with a UTF-16 byte order mark", () => {
  const be = Buffer.from([0xfe, 0xff, 0x7d, 0x42, 0x7a, 0xe0]);
  const le = Buffer.from([0xff, 0xfe, 0x42, 0x7d, 0xe0, 0x7a]);
  const result = read([
    AUDIO,
    text([
      [textSample(be), 500],
      [textSample(le), 500],
    ]),
  ]);
  expect(result.chapters.map((chapter) => chapter.title)).toEqual(["終章", "終章"]);
});

it("reads an empty title from an empty, short or zero-length sample", () => {
  const result = read([
    AUDIO,
    text([
      [textSample(""), 100],
      [Buffer.from([0x00]), 100],
      [Buffer.alloc(0), 100],
    ]),
  ]);
  expect(result.chapters).toEqual([
    { startMs: 0, endMs: 100, title: "" },
    { startMs: 100, endMs: 200, title: "" },
    { startMs: 200, endMs: 300, title: "" },
  ]);
});

it("clamps a title length that runs past its sample", () => {
  const overlong = Buffer.concat([Buffer.from([0xff, 0xff]), Buffer.from("abc")]);
  const result = read([
    AUDIO,
    text([
      [overlong, 100],
      [textSample("next"), 100],
    ]),
  ]);
  expect(result.chapters.map((chapter) => chapter.title)).toEqual(["abc", "next"]);
});

it("reads a title of the maximum 65,535 bytes", () => {
  const title = "a".repeat(65_535);
  const result = read([AUDIO, text([[textSample(title), 100]])]);
  expect(result.chapters[0]?.title).toBe(title);
});

it("reports no chapters when no track has a chap reference", () => {
  const result = read([{ id: 1 }, text([[textSample("Unreferenced"), 500]])]);
  expect(result).toEqual({ found: false, chapters: [], warnings: [], pictureTrackIds: [] });
});

it("reports no chapters when chap names no text track", () => {
  const missing = read([{ id: 1, chap: [7] }]);
  const notText = read([
    { id: 1, chap: [2] },
    { id: 2, handler: "sbtl", entry: "tx3g" },
  ]);
  expect(missing).toEqual({ found: false, chapters: [], warnings: [], pictureTrackIds: [] });
  expect(notText).toEqual({ found: false, chapters: [], warnings: [], pictureTrackIds: [] });
});

it("reports no chapters for a file without moov", () => {
  const source = atom("mdat", Buffer.alloc(8));
  expect(readQuickTimeChapters(source, parseAtomTree(source)).found).toBe(false);
});

it("reads a chapter track that has no samples", () => {
  expect(read([AUDIO, text([])])).toEqual({
    found: true,
    chapters: [],
    warnings: [],
    pictureTrackIds: [],
  });
});

it.each([
  ["mdhd is missing", { timescale: null }],
  ["the timescale is 0", { timescale: 0 }],
  ["stbl is missing", { noStbl: true }],
  ["sample 1 lies outside the file", { offsetShift: 1_000_000 }],
] as const)("warns and reads nothing when %s", (reason, extra) => {
  const result = read([AUDIO, text([[textSample("Lost"), 500]], extra)]);
  expect(result).toEqual({
    found: false,
    chapters: [],
    warnings: [
      {
        severity: "warn",
        code: "mp4-chapter-malformed",
        message: `QuickTime chapters (text track): skipped, ${reason}`,
      },
    ],
    pictureTrackIds: [],
  });
});

it("records chapter picture tracks without reading their samples", () => {
  const result = read([
    { id: 1, chap: [2, 3] },
    text([[textSample("One"), 500]]),
    // Points outside the file: must not matter, the samples are never read.
    {
      id: 3,
      handler: "vide",
      entry: "jpeg",
      offsetShift: 1_000_000,
      samples: [[Buffer.alloc(4), 500]],
    },
  ]);
  expect(result.chapters).toEqual([{ startMs: 0, endMs: 500, title: "One" }]);
  expect(result.pictureTrackIds).toEqual([3]);
  expect(result.warnings).toEqual([]);
});

it.each(["jpeg", "png "])(
  "records a referenced track of %j still images as chapter pictures",
  (entry) => {
    const result = read([
      { id: 1, chap: [2, 3] },
      text([[textSample("One"), 500]]),
      { id: 3, handler: "vide", entry },
    ]);
    expect(result.pictureTrackIds).toEqual([3]);
  },
);

it("does not treat a referenced video track with another codec as chapter pictures", () => {
  const result = read([
    { id: 1, chap: [2, 3] },
    text([[textSample("One"), 500]]),
    { id: 3, handler: "vide", entry: "avc1" },
  ]);
  expect(result.pictureTrackIds).toEqual([]);
});

it("records a picture track once however often chap lists it, and without a title track", () => {
  const result = read([
    { id: 1, chap: [3, 3] },
    { id: 3, handler: "vide", entry: "jpeg" },
  ]);
  expect(result).toEqual({ found: false, chapters: [], warnings: [], pictureTrackIds: [3] });
});

it("keeps reporting the picture track when the title track is broken", () => {
  const result = read([
    { id: 1, chap: [2, 3] },
    text([[textSample("Lost"), 500]], { timescale: 0 }),
    { id: 3, handler: "vide", entry: "jpeg" },
  ]);
  expect(result.found).toBe(false);
  expect(result.pictureTrackIds).toEqual([3]);
  expect(result.warnings).toHaveLength(1);
});

it("reads at most 10,000 chapters and warns about the rest", () => {
  const samples = Array.from({ length: 10_001 }, (): [Uint8Array, number] => [textSample("x"), 10]);
  const result = read([AUDIO, text(samples)]);
  expect(result.found).toBe(true);
  expect(result.chapters).toHaveLength(10_000);
  expect(result.chapters[9_999]).toEqual({ startMs: 99_990, endMs: 100_000, title: "x" });
  expect(result.warnings).toEqual([
    {
      severity: "warn",
      code: "mp4-chapter-truncated",
      message: "QuickTime chapters (text track): read the first 10000 of 10001",
    },
  ]);
});
