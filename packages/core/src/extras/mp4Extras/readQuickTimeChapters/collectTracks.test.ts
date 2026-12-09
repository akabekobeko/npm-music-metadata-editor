import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { collectTracks } from "./collectTracks.js";

/** Build a single atom (`size + type + payload`). */
const atom = (type: string, ...parts: Uint8Array[]): Buffer => {
  const payload = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + payload.length, 0);
  head.write(type, 4, 4, "latin1");
  return Buffer.concat([head, payload]);
};

/** Build an atom in the extended-size form (`1 + type + 64-bit size + payload`). */
const largeAtom = (type: string, ...parts: Uint8Array[]): Buffer => {
  const payload = Buffer.concat(parts);
  const head = Buffer.alloc(16);
  head.writeUInt32BE(1, 0);
  head.write(type, 4, 4, "latin1");
  head.writeBigUInt64BE(BigInt(16 + payload.length), 8);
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

/** Version 0 `tkhd` / `mdhd` head: version + flags, two 32-bit times, then `value`. */
const v0 = (value: number): Buffer => u32(0, 0, 0, value, 0);

/** Version 1 `tkhd` / `mdhd` head: version + flags, two 64-bit times, then `value`. */
const v1 = (value: number): Buffer => u32(0x0100_0000, 0, 0, 0, 0, value, 0, 0);

/** Build a `hdlr` payload carrying the given handler type. */
const hdlr = (type: string): Buffer =>
  atom("hdlr", u32(0, 0), Buffer.from(type, "latin1"), Buffer.alloc(12));

/** Build an `stsd` with one sample entry of the given type. */
const stsd = (type: string): Buffer => atom("stsd", u32(0, 1), atom(type, Buffer.alloc(8)));

/** Parse `moov` bytes and collect its tracks. */
const collect = (...traks: Uint8Array[]): ReturnType<typeof collectTracks> => {
  const source = atom("moov", atom("mvhd", Buffer.alloc(100)), ...traks);
  const moov = parseAtomTree(source)[0] as Atom;
  return collectTracks(source, moov);
};

it("collects the track ID, handler, timescale, sample entry and stbl of each trak", () => {
  const tracks = collect(
    atom(
      "trak",
      atom("tkhd", v0(1)),
      atom("tref", atom("chap", u32(2, 3))),
      atom(
        "mdia",
        atom("mdhd", v0(44_100)),
        hdlr("soun"),
        atom("minf", atom("stbl", stsd("mp4a"))),
      ),
    ),
    atom(
      "trak",
      atom("tkhd", v0(2)),
      atom("mdia", atom("mdhd", v0(1_000)), hdlr("text"), atom("minf", atom("stbl", stsd("text")))),
    ),
  );

  expect(tracks).toHaveLength(2);
  expect(tracks[0]).toMatchObject({
    trackId: 1,
    handlerType: "soun",
    timescale: 44_100,
    sampleEntryType: "mp4a",
    chapterTrackIds: [2, 3],
  });
  expect(tracks[0]?.trak.type).toBe("trak");
  expect(tracks[0]?.stbl?.type).toBe("stbl");
  expect(tracks[1]).toMatchObject({
    trackId: 2,
    handlerType: "text",
    timescale: 1_000,
    sampleEntryType: "text",
    chapterTrackIds: [],
  });
});

it("reads the 64-bit (version 1) layouts of tkhd and mdhd", () => {
  const [track] = collect(
    atom("trak", atom("tkhd", v1(7)), atom("mdia", atom("mdhd", v1(90_000)), hdlr("text"))),
  );
  expect(track?.trackId).toBe(7);
  expect(track?.timescale).toBe(90_000);
});

it("leaves out what a trak does not carry", () => {
  const [track] = collect(atom("trak", atom("tkhd", v0(1))));
  expect(track).toEqual({ trak: expect.anything(), trackId: 1, chapterTrackIds: [] });
});

it("leaves out fields whose atoms are too short to hold them", () => {
  const [track] = collect(
    atom(
      "trak",
      atom("tkhd", u32(0, 0, 0)),
      atom(
        "mdia",
        // Version 1 needs 24 bytes before the timescale ends; this stops at 20.
        atom("mdhd", u32(0x0100_0000, 0, 0, 0, 0)),
        atom("hdlr", u32(0, 0)),
        atom("minf", atom("stbl", atom("stsd", u32(0, 1)))),
      ),
    ),
  );
  expect(track?.trackId).toBeUndefined();
  expect(track?.timescale).toBeUndefined();
  expect(track?.handlerType).toBeUndefined();
  expect(track?.sampleEntryType).toBeUndefined();
  expect(track?.stbl?.type).toBe("stbl");
});

it("finds chap behind other reference types and uses only the first chap", () => {
  const [track] = collect(
    atom(
      "trak",
      atom("tkhd", v0(1)),
      atom("tref", atom("tmcd", u32(9)), atom("chap", u32(2)), atom("chap", u32(5))),
    ),
  );
  expect(track?.chapterTrackIds).toEqual([2]);
});

it("returns no chapter track IDs for a tref without chap or with an empty chap", () => {
  const tracks = collect(
    atom("trak", atom("tref", atom("tmcd", u32(9)))),
    atom("trak", atom("tref", atom("chap"))),
    atom("trak", atom("tref")),
  );
  expect(tracks.map((track) => track.chapterTrackIds)).toEqual([[], [], []]);
});

it("stops at a malformed box inside tref instead of failing", () => {
  const tracks = collect(
    // Child size smaller than a box header.
    atom("trak", atom("tref", u32(4), Buffer.from("chap"), u32(2))),
    // Child size running past the tref payload.
    atom("trak", atom("tref", u32(64), Buffer.from("chap"), u32(2))),
  );
  expect(tracks.map((track) => track.chapterTrackIds)).toEqual([[], []]);
});

it("reads an extended-size chap and one behind an extended-size sibling", () => {
  const tracks = collect(
    atom("trak", atom("tref", largeAtom("chap", u32(2, 3)))),
    atom("trak", atom("tref", largeAtom("tmcd", u32(9)), atom("chap", u32(4)))),
  );
  expect(tracks.map((track) => track.chapterTrackIds)).toEqual([[2, 3], [4]]);
});

it("reads a chap whose size 0 runs to the end of tref", () => {
  const [track] = collect(atom("trak", atom("tref", u32(0), Buffer.from("chap"), u32(2, 3))));
  expect(track?.chapterTrackIds).toEqual([2, 3]);
});

it("stops at an extended-size box that is truncated or runs past tref", () => {
  const past = largeAtom("chap", u32(2));
  past.writeBigUInt64BE(0xffff_ffff_ffff_ffffn, 8);
  const short = largeAtom("chap", u32(2));
  short.writeBigUInt64BE(8n, 8);
  const tracks = collect(
    atom("trak", atom("tref", past)),
    atom("trak", atom("tref", short)),
    // Size 1 but no room for the 64-bit size.
    atom("trak", atom("tref", u32(1), Buffer.from("chap"), u32(2))),
  );
  expect(tracks.map((track) => track.chapterTrackIds)).toEqual([[], [], []]);
});

it("ignores trailing bytes of a chap that do not make a whole track ID", () => {
  const [track] = collect(atom("trak", atom("tref", atom("chap", u32(2), Buffer.from([0, 0])))));
  expect(track?.chapterTrackIds).toEqual([2]);
});

it("caps the track IDs taken from one chap", () => {
  const ids = Array.from({ length: 1_000 }, (_, index) => index + 1);
  const [track] = collect(atom("trak", atom("tref", atom("chap", u32(...ids)))));
  expect(track?.chapterTrackIds).toHaveLength(64);
  expect(track?.chapterTrackIds[63]).toBe(64);
});

it("returns nothing for a moov without traks", () => {
  expect(collect()).toEqual([]);
});
