import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { atom, buildMp4, u32 } from "../../../../tests/helpers/buildMp4.js";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { readMovieHeader } from "./readMovieHeader.js";

/** Parse a file and read its movie header. */
const read = (bytes: Uint8Array) => {
  const moov = parseAtomTree(bytes).find((entry) => entry.type === "moov") as Atom;
  return { header: readMovieHeader(bytes, moov), moov };
};

it("reads a version 0 mvhd", () => {
  const { bytes } = buildMp4({
    layout: ["moov"],
    tracks: [],
    movieTimescale: 44_100,
    movieTime: 0x1234_5678,
    nextTrackId: 9,
  });
  const { header } = read(bytes);
  expect(header).toMatchObject({
    timescale: 44_100,
    creationTime: 0x1234_5678,
    modificationTime: 0x1234_5678,
    nextTrackId: { value: 9 },
  });
  expect(Buffer.from(bytes).readUInt32BE(header.nextTrackId?.offset as number)).toBe(9);
});

it("reads a version 1 mvhd, whose times are 64-bit", () => {
  const { bytes } = buildMp4({
    layout: ["moov"],
    tracks: [],
    mvhdVersion: 1,
    movieTime: 77,
    nextTrackId: 4,
  });
  const { header } = read(bytes);
  expect(header).toMatchObject({
    timescale: 600,
    creationTime: 77,
    modificationTime: 77,
    nextTrackId: { value: 4 },
  });
  expect(Buffer.from(bytes).readUInt32BE(header.nextTrackId?.offset as number)).toBe(4);
});

it("reports 0 for a 64-bit time that does not fit 32 bits", () => {
  const mvhd = atom("mvhd", u32(0x0100_0000, 1, 0, 0, 5, 600, 0, 0), Buffer.alloc(76), u32(2));
  const bytes = atom("moov", mvhd);
  expect(read(bytes).header).toMatchObject({ creationTime: 0, modificationTime: 5 });
});

it("falls back to defaults without mvhd or with one too short to read", () => {
  const fallback = { timescale: 1000, creationTime: 0, modificationTime: 0 };
  expect(read(atom("moov")).header).toEqual(fallback);
  expect(read(atom("moov", atom("mvhd"))).header).toEqual(fallback);
  expect(read(atom("moov", atom("mvhd", u32(0, 1, 2)))).header).toEqual(fallback);
});

it("leaves next_track_ID out when mvhd ends before it", () => {
  const { header } = read(atom("moov", atom("mvhd", u32(0, 1, 2, 48_000, 0))));
  expect(header).toEqual({ timescale: 48_000, creationTime: 1, modificationTime: 2 });
});

it("treats a timescale of 0 as unknown", () => {
  expect(read(atom("moov", atom("mvhd", u32(0, 0, 0, 0, 0)))).header.timescale).toBe(1000);
});
