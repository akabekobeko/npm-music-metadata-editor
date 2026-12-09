import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { buildMp4 } from "../../../../tests/helpers/buildMp4.js";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { collectTracks } from "../readQuickTimeChapters/collectTracks.js";
import { assertChangesAreSafe } from "./assertChangesAreSafe.js";

/** A file with one audio track of two chunks: 20 bytes, a 10-byte gap, 20 bytes. */
const { bytes, offsets } = buildMp4({
  layout: [
    "moov",
    {
      pieces: [
        { key: "a", bytes: Buffer.alloc(20, 1) },
        { key: "gap", bytes: Buffer.alloc(10, 2) },
        { key: "b", bytes: Buffer.alloc(20, 3) },
      ],
    },
  ],
  tracks: [{ id: 1, handler: "soun", entry: "mp4a", chunks: ["a", "b"] }],
});
const remaining = collectTracks(
  bytes,
  parseAtomTree(bytes).find((entry) => entry.type === "moov") as Atom,
);
const A = offsets.a as number;
const GAP = offsets.gap as number;

/** Run the check for changes given as `[offset, oldLength]`. */
const check =
  (...changes: Array<[offset: number, oldLength: number]>) =>
  (): void =>
    assertChangesAreSafe({
      source: bytes,
      remaining,
      changes: changes.map(([offset, oldLength]) => ({ offset, oldLength })),
    });

const OVERLAPS_TRACK = expect.objectContaining({
  name: "MmeError",
  code: "unsupported-feature",
  message: expect.stringContaining("overlap the data of another track"),
});
const SHARED = expect.objectContaining({
  name: "MmeError",
  code: "unsupported-feature",
  message: expect.stringContaining("share sample data"),
});

it("accepts changes in the gaps between chunks, touching them on either side", () => {
  expect(check([GAP, 10])).not.toThrow();
  expect(check([GAP, 4], [GAP + 4, 6])).not.toThrow();
  expect(check()).not.toThrow();
});

it("accepts insertions at the edges of a chunk", () => {
  expect(check([A, 0])).not.toThrow();
  expect(check([A + 20, 0])).not.toThrow();
  expect(check([GAP + 10, 0])).not.toThrow();
});

it("rejects removing a chunk, part of one, or a range reaching into one", () => {
  expect(check([A, 20])).toThrow(OVERLAPS_TRACK);
  expect(check([A + 8, 5])).toThrow(OVERLAPS_TRACK);
  expect(check([A + 19, 1])).toThrow(OVERLAPS_TRACK);
  expect(check([GAP, 11])).toThrow(OVERLAPS_TRACK);
  expect(check([GAP - 1, 3])).toThrow(OVERLAPS_TRACK);
  expect(check([A - 4, 100])).toThrow(OVERLAPS_TRACK);
});

it("rejects an insertion inside a chunk", () => {
  expect(check([A + 1, 0])).toThrow(OVERLAPS_TRACK);
  expect(check([A + 19, 0])).toThrow(OVERLAPS_TRACK);
});

it("rejects changes that overlap each other, in whatever order they come", () => {
  expect(check([GAP, 6], [GAP + 5, 2])).toThrow(SHARED);
  expect(check([GAP + 5, 2], [GAP, 6])).toThrow(SHARED);
  expect(check([GAP, 10], [GAP + 3, 0])).toThrow(SHARED);
  // An insertion right where a removal starts is not an overlap.
  expect(check([GAP, 10], [GAP, 0])).not.toThrow();
});

it("takes a chunk of unknown size to reach to the end of the file", () => {
  // Without stsz the sizes cannot be worked out.
  const sizeless = remaining.map((track) => ({
    ...track,
    stbl: {
      ...(track.stbl as Atom),
      children: (track.stbl?.children ?? []).filter((child) => child.type !== "stsz"),
    },
  }));
  const run = (offset: number, oldLength: number) => (): void =>
    assertChangesAreSafe({ source: bytes, remaining: sizeless, changes: [{ offset, oldLength }] });
  // Nothing at or behind the first byte of the first chunk may go.
  expect(run(A, 1)).toThrow(OVERLAPS_TRACK);
  expect(run(A - 2, 3)).toThrow(OVERLAPS_TRACK);
  expect(run(A + 1, 5)).toThrow(OVERLAPS_TRACK);
  expect(run(GAP, 10)).toThrow(OVERLAPS_TRACK);
  expect(run(GAP, 0)).toThrow(OVERLAPS_TRACK);
  // In front of every chunk is still fine.
  expect(run(A, 0)).not.toThrow();
  expect(run(A - 4, 4)).not.toThrow();
});

it("ignores a chunk known to hold nothing", () => {
  const empty = remaining.map((track) => ({
    ...track,
    stbl: {
      ...(track.stbl as Atom),
      children: (track.stbl?.children ?? []).map((child) =>
        child.type === "stsz" ? { ...child, payloadSize: 12 } : child,
      ),
    },
  }));
  // Claim zero samples: every chunk is then empty.
  const patched = Buffer.from(bytes);
  for (const track of empty) {
    const stsz = track.stbl.children.find((child) => child.type === "stsz") as Atom;
    patched.writeUInt32BE(0, stsz.payloadOffset + 8);
  }

  expect(() =>
    assertChangesAreSafe({
      source: patched,
      remaining: empty,
      changes: [{ offset: A, oldLength: 20 }],
    }),
  ).not.toThrow();
});
