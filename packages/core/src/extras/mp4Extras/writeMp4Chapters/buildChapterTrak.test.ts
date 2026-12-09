import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { findAtom } from "../../../formats/mp4/atom/findAtom.js";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { buildAtom } from "../../../formats/mp4/writeMp4/buildAtom.js";
import { collectTracks } from "../readQuickTimeChapters/collectTracks.js";
import { readSampleTable } from "../readQuickTimeChapters/readSampleTable.js";
import { buildChapterTrak } from "./buildChapterTrak.js";

const ARGS = {
  trackId: 7,
  durationsMs: [1_000, 2_500],
  sampleSizes: [19, 16],
  chunkOffset: 4_096,
  movieTimescale: 600,
  creationTime: 0x1111_1111,
  modificationTime: 0x2222_2222,
};

/** Wrap a `trak` in `moov`, parse it and return the pieces under test. */
const parse = (trak: Uint8Array) => {
  // Padding stands in for the mdat the sample offsets point into.
  const source = Buffer.concat([buildAtom("moov", trak), Buffer.alloc(8_192)]);
  const moov = parseAtomTree(source)[0] as Atom;
  const view = Buffer.from(source);
  const find = (...path: string[]): Atom =>
    findAtom(moov.children ?? [], ["trak", ...path]) as Atom;
  const hex = (entry: Atom): string =>
    view.toString("hex", entry.payloadOffset, entry.payloadOffset + entry.payloadSize);
  return { source, moov, view, find, hex };
};

it("builds a text track the reader resolves", () => {
  const { source, moov } = parse(buildChapterTrak(ARGS));
  const [track] = collectTracks(source, moov);
  expect(track).toMatchObject({
    trackId: 7,
    handlerType: "text",
    timescale: 1000,
    sampleEntryType: "text",
    chapterTrackIds: [],
  });
  expect(readSampleTable(source, track?.stbl as Atom)).toEqual({
    ok: true,
    declaredCount: 2,
    samples: [
      { offset: 4_096, size: 19, durationTicks: 1_000 },
      { offset: 4_115, size: 16, durationTicks: 2_500 },
    ],
  });
});

it("lays the atoms out as tkhd, mdia (mdhd, hdlr, minf (gmhd, dinf, stbl))", () => {
  const { find } = parse(buildChapterTrak(ARGS));
  const types = (entry: Atom): string[] => (entry.children ?? []).map((child) => child.type);
  expect(types(find())).toEqual(["tkhd", "mdia"]);
  expect(types(find("mdia"))).toEqual(["mdhd", "hdlr", "minf"]);
  expect(types(find("mdia", "minf"))).toEqual(["gmhd", "dinf", "stbl"]);
  expect(types(find("mdia", "minf", "stbl"))).toEqual(["stsd", "stts", "stsc", "stsz", "stco"]);
});

it("writes tkhd as version 0, flags 7, layer 2, with the duration in movie ticks", () => {
  const { find, hex } = parse(buildChapterTrak(ARGS));
  const tkhd = find("tkhd");
  expect(tkhd.size).toBe(92);
  expect(hex(tkhd)).toBe(
    [
      "00000007", // version 0, flags: enabled | in movie | in preview
      "11111111", // creation time
      "22222222", // modification time
      "00000007", // track ID
      "00000000",
      "00000834", // 3500 ms at 600 ticks per second = 2100
      "0000000000000000",
      "0002", // layer
      "0000", // alternate group
      "0000", // volume
      "0000",
      "000100000000000000000000000000000001000000000000000000000000000040000000",
      "00000000", // width
      "00000000", // height
    ].join(""),
  );
});

it("writes mdhd with timescale 1000, the total duration and language und", () => {
  const { find, hex } = parse(buildChapterTrak(ARGS));
  expect(find("mdia", "mdhd").size).toBe(32);
  expect(hex(find("mdia", "mdhd"))).toBe(
    ["00000000", "11111111", "22222222", "000003e8", "00000dac", "55c4", "0000"].join(""),
  );
});

it("writes hdlr as a text handler named Chapter titles", () => {
  const { find, hex } = parse(buildChapterTrak(ARGS));
  expect(hex(find("mdia", "hdlr"))).toBe(
    [
      "00000000",
      "00000000",
      Buffer.from("text").toString("hex"),
      "000000000000000000000000",
      Buffer.from("Chapter titles\0").toString("hex"),
    ].join(""),
  );
});

it("writes the fixed media headers the way ATL.NET does", () => {
  const { find, hex } = parse(buildChapterTrak(ARGS));
  const gmhd = find("mdia", "minf", "gmhd");
  expect(gmhd.size).toBe(76);
  expect(hex(gmhd)).toBe(
    [
      "00000018676d696e", // gmin, 24 bytes
      "00000000", // version, flags
      "0040", // graphics mode
      "800080008000", // opcolor
      "0000", // balance
      "0000",
      "0000002c74657874", // text, 44 bytes
      "000100000000000000000000000000000001000000000000000000000000000040000000",
    ].join(""),
  );
  const dinf = find("mdia", "minf", "dinf");
  expect(dinf.size).toBe(36);
  expect(hex(dinf)).toBe("0000001c6472656600000000000000010000000c75726c2000000001");
});

it("writes one text sample description of 59 bytes", () => {
  const { find, hex } = parse(buildChapterTrak(ARGS));
  expect(hex(find("mdia", "minf", "stbl", "stsd"))).toBe(
    [
      "00000000",
      "00000001", // one description
      "0000003b74657874", // text, 59 bytes
      "000000000000", // reserved
      "0001", // data reference index
      "00000001", // display flags
      "00000001", // text justification
      "00".repeat(35),
    ].join(""),
  );
});

it("writes one stts entry per chapter and a single chunk", () => {
  const { find, hex } = parse(buildChapterTrak(ARGS));
  const stbl = ["mdia", "minf", "stbl"];
  expect(hex(find(...stbl, "stts"))).toBe(
    "00000000" + "00000002" + "00000001000003e8" + "00000001000009c4",
  );
  expect(hex(find(...stbl, "stsc"))).toBe("00000000" + "00000001" + "000000010000000200000001");
  expect(hex(find(...stbl, "stsz"))).toBe(
    "00000000" + "00000000" + "00000002" + "0000001300000010",
  );
  expect(hex(find(...stbl, "stco"))).toBe("00000000" + "00000001" + "00001000");
});

it("switches to co64 once the chunk offset needs more than 32 bits", () => {
  const stbl = ["mdia", "minf", "stbl"];
  const last = parse(buildChapterTrak({ ...ARGS, chunkOffset: 0xffff_ffff }));
  expect(last.hex(last.find(...stbl, "stco"))).toBe("0000000000000001ffffffff");

  const wide = parse(buildChapterTrak({ ...ARGS, chunkOffset: 0x1_0000_0000 }));
  expect(findAtom(wide.moov.children ?? [], ["trak", ...stbl, "stco"])).toBeUndefined();
  expect(wide.hex(wide.find(...stbl, "co64"))).toBe("00000000000000010000000100000000");
});

it("places a carried-over edts between tkhd and mdia", () => {
  const edts = buildAtom("edts", buildAtom("elst", Buffer.alloc(16)));
  const { find, view } = parse(buildChapterTrak({ ...ARGS, edts }));
  expect((find().children ?? []).map((child) => child.type)).toEqual(["tkhd", "edts", "mdia"]);
  const kept = find("edts");
  expect(Buffer.compare(view.subarray(kept.offset, kept.offset + kept.size), edts)).toBe(0);
});

it("caps the tkhd duration when the movie timescale makes it overflow", () => {
  const { find, view } = parse(
    buildChapterTrak({
      ...ARGS,
      durationsMs: [4_000_000_000],
      sampleSizes: [14],
      movieTimescale: 44_100,
    }),
  );
  expect(view.readUInt32BE(find("tkhd").payloadOffset + 20)).toBe(0xffff_ffff);
  expect(view.readUInt32BE(find("mdia", "mdhd").payloadOffset + 16)).toBe(4_000_000_000);
});

it("builds the same bytes for the same arguments", () => {
  expect(Buffer.compare(buildChapterTrak(ARGS), buildChapterTrak(ARGS))).toBe(0);
});
