import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { atom, u32 } from "../../../../tests/helpers/buildMp4.js";
import { listBoxes } from "../../../formats/mp4/atom/listBoxes.js";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { rewriteChapterReference } from "./rewriteChapterReference.js";

const TKHD = atom("tkhd", Buffer.alloc(84));
const MDIA = atom("mdia", atom("mdhd", Buffer.alloc(24)));

/** Arguments of one rewrite, minus the bytes. */
type Options = { removed?: number[]; chapterTrackId?: number };

/** Build `moov > trak` from the given children and rewrite its chapter reference. */
const rewrite = (children: Uint8Array[], { removed = [], chapterTrackId }: Options = {}) => {
  const source = atom("moov", atom("trak", ...children));
  const trak = (parseAtomTree(source)[0] as Atom).children?.[0] as Atom;
  const original = source.subarray(trak.offset, trak.offset + trak.size);
  const result = rewriteChapterReference({
    source,
    trak,
    removedTrackIds: new Set(removed),
    ...(chapterTrackId === undefined ? {} : { chapterTrackId }),
  });
  return { original, result, shape: describe_(result) };
};

/** Describe a `trak`: its children, and the boxes of its `tref` with their payload in hex. */
const describe_ = (trak: Uint8Array) => {
  const source = atom("moov", trak);
  const parsed = (parseAtomTree(source)[0] as Atom).children?.[0] as Atom;
  const tref = parsed.children?.find((child) => child.type === "tref");
  const end = tref === undefined ? 0 : tref.payloadOffset + tref.payloadSize;
  const walk =
    tref === undefined ? undefined : listBoxes({ source, start: tref.payloadOffset, end });
  return {
    children: (parsed.children ?? []).map((child) => child.type),
    tref: walk?.boxes.map(
      (box) =>
        `${box.type}:${source.toString("hex", box.payloadOffset, box.payloadOffset + box.payloadSize)}`,
    ),
    tail: walk === undefined ? 0 : end - walk.stoppedAt,
  };
};

it("returns the source bytes for a track that needs no change", () => {
  for (const children of [
    [TKHD, MDIA],
    [TKHD, atom("tref", atom("tmcd", u32(9))), MDIA],
    [TKHD, atom("tref", atom("chap", u32(4))), MDIA],
  ]) {
    const { original, result } = rewrite(children, { removed: [2] });
    expect(result.buffer).toBe(original.buffer);
    expect(result.byteOffset).toBe(original.byteOffset);
    expect(result).toHaveLength(original.length);
  }
});

it("appends a tref with chap to a track that has none", () => {
  const { shape } = rewrite([TKHD, MDIA], { chapterTrackId: 6 });
  expect(shape).toEqual({ children: ["tkhd", "mdia", "tref"], tref: ["chap:00000006"], tail: 0 });
});

it("appends chap to an existing tref, after the other references", () => {
  const { shape } = rewrite([TKHD, atom("tref", atom("tmcd", u32(9))), MDIA], {
    chapterTrackId: 6,
  });
  expect(shape).toEqual({
    children: ["tkhd", "tref", "mdia"],
    tref: ["tmcd:00000009", "chap:00000006"],
    tail: 0,
  });
});

it("puts the new ID first in an existing chap, keeping its place and the IDs that are not removed", () => {
  const { shape } = rewrite(
    [TKHD, atom("tref", atom("chap", u32(2, 3, 8)), atom("tmcd", u32(9))), MDIA],
    { removed: [2, 3], chapterTrackId: 2 },
  );
  expect(shape.tref).toEqual(["chap:0000000200000008", "tmcd:00000009"]);
});

it("lists the new ID once when the chap already holds it", () => {
  const { shape } = rewrite([TKHD, atom("tref", atom("chap", u32(8, 6, 6)))], {
    chapterTrackId: 6,
  });
  expect(shape.tref).toEqual(["chap:0000000600000008"]);
});

it("keeps the IDs past the 64 the reader looks at", () => {
  const ids = Array.from({ length: 70 }, (_, index) => index + 10);
  const { shape } = rewrite([TKHD, atom("tref", atom("chap", u32(2, ...ids)))], {
    removed: [2],
    chapterTrackId: 2,
  });
  const hex = (id: number): string => id.toString(16).padStart(8, "0");
  expect(shape.tref).toEqual([`chap:${[2, ...ids].map(hex).join("")}`]);
});

it("only replaces the first chap; later ones just lose the removed IDs", () => {
  const { shape } = rewrite(
    [TKHD, atom("tref", atom("chap", u32(2)), atom("chap", u32(2, 5)), atom("chap", u32(2)))],
    { removed: [2], chapterTrackId: 7 },
  );
  expect(shape.tref).toEqual(["chap:00000007", "chap:00000005"]);
});

it("drops chap, and the emptied tref, when its only track is removed", () => {
  const { shape } = rewrite([TKHD, atom("tref", atom("chap", u32(2))), MDIA], { removed: [2] });
  expect(shape).toEqual({ children: ["tkhd", "mdia"], tref: undefined, tail: 0 });
});

it("keeps tref for its other references when chap is dropped", () => {
  const { shape } = rewrite([TKHD, atom("tref", atom("chap", u32(2, 3)), atom("tmcd", u32(9)))], {
    removed: [2, 3],
  });
  expect(shape.tref).toEqual(["tmcd:00000009"]);
});

it("takes only the removed IDs out of a chap that lists others too", () => {
  const { shape } = rewrite([TKHD, atom("tref", atom("chap", u32(2, 5, 3)))], { removed: [2, 3] });
  expect(shape.tref).toEqual(["chap:00000005"]);
});

it("keeps bytes at the end of tref that are not a box, behind the boxes", () => {
  const garbage = Buffer.from([0xde, 0xad, 0xbe]);
  const added = rewrite([TKHD, atom("tref", atom("tmcd", u32(9)), garbage)], { chapterTrackId: 6 });
  expect(added.shape).toEqual({
    children: ["tkhd", "tref"],
    tref: ["tmcd:00000009", "chap:00000006"],
    tail: 3,
  });
  expect(Buffer.from(added.result).subarray(-3)).toEqual(garbage);

  // With only garbage left, tref is kept rather than dropped.
  const removed = rewrite([TKHD, atom("tref", atom("chap", u32(2)), garbage)], { removed: [2] });
  expect(removed.shape).toEqual({ children: ["tkhd", "tref"], tref: [], tail: 3 });
});

it("fixes the trak size after the change", () => {
  const { result } = rewrite([TKHD, MDIA], { chapterTrackId: 6 });
  expect(Buffer.from(result).readUInt32BE(0)).toBe(result.length);
  expect(result).toHaveLength(8 + TKHD.length + MDIA.length + 20);
});
