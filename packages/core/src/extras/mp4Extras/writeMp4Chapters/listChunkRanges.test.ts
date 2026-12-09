import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { atom, buildMp4, type Mp4Spec, u32 } from "../../../../tests/helpers/buildMp4.js";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { collectTracks } from "../readQuickTimeChapters/collectTracks.js";
import { listChunkRanges } from "./listChunkRanges.js";

/** Parse a bare `stbl` built from the given tables. */
const stblOf = (...tables: Uint8Array[]) => {
  const source = atom("moov", atom("stbl", ...tables));
  const stbl = (parseAtomTree(source)[0] as Atom).children?.[0] as Atom;
  return { source, stbl };
};

const list = (...tables: Uint8Array[]) => {
  const { source, stbl } = stblOf(...tables);
  return listChunkRanges(source, stbl);
};

it("lists the chunks of a track built by the test helper", () => {
  const spec: Mp4Spec = {
    layout: [
      "moov",
      {
        pieces: [
          { key: "a", bytes: Buffer.alloc(10), sampleSizes: [4, 6] },
          { key: "b", bytes: Buffer.alloc(7) },
        ],
      },
    ],
    tracks: [{ id: 1, handler: "soun", entry: "mp4a", chunks: ["a", "b"] }],
  };
  const { bytes, offsets } = buildMp4(spec);
  const moov = parseAtomTree(bytes).find((entry) => entry.type === "moov") as Atom;
  const [track] = collectTracks(bytes, moov);
  expect(listChunkRanges(bytes, track?.stbl as Atom)).toEqual([
    { offset: offsets.a, size: 10 },
    { offset: offsets.b, size: 7 },
  ]);
});

it("applies each stsc run to the chunks it covers", () => {
  expect(
    list(
      atom("stsc", u32(0, 2, 1, 2, 1, 3, 1, 1)),
      atom("stsz", u32(0, 0, 5, 1, 2, 3, 4, 5)),
      atom("stco", u32(0, 3, 100, 200, 300)),
    ),
  ).toEqual([
    { offset: 100, size: 3 },
    { offset: 200, size: 7 },
    { offset: 300, size: 5 },
  ]);
});

it("uses the uniform sample size and reads co64 offsets", () => {
  expect(
    list(
      atom("stsc", u32(0, 1, 1, 3, 1)),
      atom("stsz", u32(0, 10, 5)),
      atom("co64", u32(0, 2, 0, 100, 1, 0)),
    ),
  ).toEqual([
    { offset: 100, size: 30 },
    // Only two samples are left for the second chunk.
    { offset: 0x1_0000_0000, size: 20 },
  ]);
});

it("stops at the last sample however many a run declares per chunk", () => {
  expect(
    list(
      atom("stsc", u32(0, 1, 1, 0xffff_ffff, 1)),
      atom("stsz", u32(0, 0, 2, 8, 9)),
      atom("stco", u32(0, 2, 100, 200)),
    ),
  ).toEqual([
    { offset: 100, size: 17 },
    { offset: 200, size: 0 },
  ]);
});

it("reports size 0 when stsc or stsz is missing or declares more than it holds", () => {
  const stco = atom("stco", u32(0, 1, 100));
  const unknown = [{ offset: 100, size: 0 }];
  expect(list(stco)).toEqual(unknown);
  expect(list(atom("stsz", u32(0, 4, 1)), stco)).toEqual(unknown);
  expect(list(atom("stsc", u32(0, 9, 1, 1, 1)), atom("stsz", u32(0, 4, 1)), stco)).toEqual(unknown);
  expect(list(atom("stsc", u32(0, 1, 1, 1, 1)), atom("stsz", u32(0, 0, 9, 4)), stco)).toEqual(
    unknown,
  );
  expect(list(atom("stsc", u32(0, 1, 1, 1, 1)), atom("stsz", u32(0)), stco)).toEqual(unknown);
});

it("reports size 0 for chunks in front of the first stsc run", () => {
  expect(
    list(
      atom("stsc", u32(0, 1, 2, 1, 1)),
      atom("stsz", u32(0, 4, 2)),
      atom("stco", u32(0, 2, 100, 200)),
    ),
  ).toEqual([
    { offset: 100, size: 0 },
    { offset: 200, size: 4 },
  ]);
});

it("lists nothing without a usable chunk offset table", () => {
  expect(list(atom("stsz", u32(0, 4, 1)))).toEqual([]);
  expect(list(atom("stco", u32(0)))).toEqual([]);
  expect(list(atom("stco", u32(0, 5, 100)))).toEqual([]);
});
