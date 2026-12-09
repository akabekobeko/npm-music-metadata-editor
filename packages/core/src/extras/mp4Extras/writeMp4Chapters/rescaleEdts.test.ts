import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { atom, u32 } from "../../../../tests/helpers/buildMp4.js";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { rescaleEdts } from "./rescaleEdts.js";

/** Wrap an `edts` in a `trak` and rescale it from the given timescale. */
const rescale = (edts: Uint8Array, fromTimescale: number | undefined) => {
  const source = atom("moov", atom("trak", edts));
  const trak = (parseAtomTree(source)[0] as Atom).children?.[0] as Atom;
  // `edts` is the first and only child; locate it by position rather than by parsing.
  const parsed: Atom = {
    type: "edts",
    offset: trak.payloadOffset,
    size: edts.length,
    payloadOffset: trak.payloadOffset + 8,
    payloadSize: edts.length - 8,
  } as Atom;
  const result = rescaleEdts({ source, edts: parsed, fromTimescale });
  return result === undefined ? undefined : Buffer.from(result).toString("hex");
};

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

/** A version 0 `elst` from `[segment_duration, media_time]` pairs. */
const elst0 = (...entries: Array<[number, number]>) => {
  const body = Buffer.alloc(8 + entries.length * 12);
  body.writeUInt32BE(entries.length, 4);
  entries.forEach(([duration, mediaTime], index) => {
    body.writeUInt32BE(duration, 8 + index * 12);
    body.writeInt32BE(mediaTime, 12 + index * 12);
    body.writeUInt32BE(0x0001_0000, 16 + index * 12);
  });
  return atom("elst", body);
};

it("copies the edit list unchanged when the old media already ran at 1000 ticks", () => {
  const edts = atom("edts", elst0([3_000, 500]));
  expect(rescale(edts, 1000)).toBe(hex(edts));
});

it("converts media_time to milliseconds and keeps segment_duration", () => {
  const edts = atom("edts", elst0([3_000, 48_000], [600, 24_000]));
  expect(rescale(edts, 48_000)).toBe(hex(atom("edts", elst0([3_000, 1_000], [600, 500]))));
});

it("keeps the media_time of an empty edit (-1)", () => {
  const edts = atom("edts", elst0([600, -1], [3_000, 44_100]));
  expect(rescale(edts, 44_100)).toBe(hex(atom("edts", elst0([600, -1], [3_000, 1_000]))));
});

it("converts the 64-bit media_time of a version 1 edit list", () => {
  const entry = (duration: bigint, mediaTime: bigint) => {
    const bytes = Buffer.alloc(20);
    bytes.writeBigUInt64BE(duration, 0);
    bytes.writeBigInt64BE(mediaTime, 8);
    bytes.writeUInt32BE(0x0001_0000, 16);
    return bytes;
  };
  const build = (...entries: Buffer[]) =>
    atom("edts", atom("elst", u32(0x0100_0000, entries.length), ...entries));
  expect(rescale(build(entry(9n, 90_000n), entry(5n, -1n)), 90_000)).toBe(
    hex(build(entry(9n, 1_000n), entry(5n, -1n))),
  );
});

it("gives no edit list when it cannot be converted", () => {
  const edts = atom("edts", elst0([3_000, 48_000]));
  // The timescale of the old media is unknown.
  expect(rescale(edts, undefined)).toBeUndefined();
  expect(rescale(edts, 0)).toBeUndefined();
  // Unknown version, an entry count larger than the atom, a truncated head, trailing junk.
  expect(rescale(atom("edts", atom("elst", u32(0x0200_0000, 0))), 48_000)).toBeUndefined();
  expect(rescale(atom("edts", atom("elst", u32(0, 5, 1, 2, 3))), 48_000)).toBeUndefined();
  expect(rescale(atom("edts", atom("elst", u32(0))), 48_000)).toBeUndefined();
  expect(rescale(atom("edts", elst0([1, 2]), Buffer.from([1, 2, 3])), 48_000)).toBeUndefined();
});

it("copies an edts without elst as it is", () => {
  const edts = atom("edts", atom("free", Buffer.alloc(4)));
  expect(rescale(edts, 48_000)).toBe(hex(edts));
});
