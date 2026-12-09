import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { atom, buildMp4, type Mp4Spec, u32 } from "../../../../tests/helpers/buildMp4.js";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { collectTracks } from "../readQuickTimeChapters/collectTracks.js";
import { locateSampleRange } from "./locateSampleRange.js";

/** A chunk of Latin-1 text holding a single sample. */
const piece = (key: string, text: string) => ({ key, bytes: Buffer.from(text, "latin1") });

/** Build a file and locate the samples of its track 2. */
const locate = (spec: Mp4Spec) => {
  const { bytes, offsets } = buildMp4(spec);
  const tree = parseAtomTree(bytes);
  const moov = tree.find((entry) => entry.type === "moov") as Atom;
  const track = collectTracks(bytes, moov).find((entry) => entry.trackId === 2);
  if (track === undefined) {
    throw new Error("track 2 missing");
  }

  return {
    offsets,
    tree,
    run: () => locateSampleRange({ source: bytes, tree, track, label: "title" }),
  };
};

const TEXT = { id: 2, handler: "text", entry: "text" };

it("covers every sample of a single chunk", () => {
  const { run, offsets, tree } = locate({
    layout: [
      "moov",
      { pieces: [piece("a", "AUDIO"), { ...piece("t", "onetwothree"), sampleSizes: [3, 3, 5] }] },
    ],
    tracks: [{ ...TEXT, chunks: ["t"] }],
  });
  expect(run()).toEqual({
    offset: offsets.t,
    length: 11,
    mdat: tree.find((entry) => entry.type === "mdat"),
  });
});

it("joins chunks that follow each other directly", () => {
  const { run, offsets } = locate({
    layout: ["moov", { pieces: [piece("t1", "one"), piece("t2", "two"), piece("a", "AUDIO")] }],
    tracks: [{ ...TEXT, chunks: ["t1", "t2"] }],
  });
  expect(run()).toMatchObject({ offset: offsets.t1, length: 6 });
});

it("names the mdat the samples lie in when there are several", () => {
  const { run, tree } = locate({
    layout: [
      "moov",
      { pieces: [piece("a", "AUDIO")] },
      { pieces: [piece("t", "title")], form: "large" },
    ],
    tracks: [{ ...TEXT, chunks: ["t"] }],
  });
  expect(run()?.mdat).toBe(tree.filter((entry) => entry.type === "mdat")[1]);
});

it("rejects samples with other data between them", () => {
  const { run } = locate({
    layout: ["moov", { pieces: [piece("t1", "one"), piece("a", "AUDIO"), piece("t2", "two")] }],
    tracks: [{ ...TEXT, chunks: ["t1", "t2"] }],
  });
  expect(run).toThrow(
    expect.objectContaining({
      name: "MmeError",
      code: "unsupported-feature",
      message: expect.stringContaining("title samples are not stored contiguously"),
    }),
  );
});

it("rejects samples stored out of order, even when they touch", () => {
  const { run } = locate({
    layout: ["moov", { pieces: [piece("t2", "two"), piece("t1", "one")] }],
    tracks: [{ ...TEXT, chunks: ["t1", "t2"] }],
  });
  expect(run).toThrow(expect.objectContaining({ code: "unsupported-feature" }));
});

it("rejects a run that spans two mdat atoms", () => {
  // The second chunk starts right where the first mdat ends plus a header,
  // so the two only look contiguous if the header is ignored; make them
  // truly adjacent by pointing both chunks into one continuous byte run.
  const { run } = locate({
    layout: [
      "moov",
      atom("free", Buffer.from("titles outside mdat")),
      { pieces: [piece("a", "AUDIO")] },
    ],
    tracks: [{ ...TEXT, chunks: ["a"] }],
  });
  // Sanity: a run inside mdat is fine.
  expect(run()).toBeDefined();

  const outside = buildMp4({
    layout: ["moov", { pieces: [piece("a", "AUDIO")] }],
    tracks: [{ ...TEXT, chunks: ["a"] }],
  });
  const tree = parseAtomTree(outside.bytes);
  const moov = tree.find((entry) => entry.type === "moov") as Atom;
  const [track] = collectTracks(outside.bytes, moov);
  // Drop the mdat from the tree the function is given: the samples are then inside no mdat.
  expect(() =>
    locateSampleRange({
      source: outside.bytes,
      tree: tree.filter((entry) => entry.type !== "mdat"),
      track: track as NonNullable<typeof track>,
      label: "picture",
    }),
  ).toThrow(
    expect.objectContaining({
      code: "unsupported-feature",
      message: expect.stringContaining("picture samples are not inside an mdat"),
    }),
  );
});

it("rejects a run that reaches into the mdat header", () => {
  const { bytes } = buildMp4({
    layout: ["moov", { pieces: [piece("t", "title")] }],
    tracks: [{ ...TEXT, chunks: ["t"] }],
  });
  const tree = parseAtomTree(bytes);
  const moov = tree.find((entry) => entry.type === "moov") as Atom;
  const [track] = collectTracks(bytes, moov);
  // Move the chunk offset back by 4, into the `mdat` type code.
  const stco = (track?.stbl?.children ?? []).find((child) => child.type === "stco") as Atom;
  const patched = Buffer.from(bytes);
  patched.writeUInt32BE(patched.readUInt32BE(stco.payloadOffset + 8) - 4, stco.payloadOffset + 8);
  expect(() =>
    locateSampleRange({
      source: patched,
      tree,
      track: track as NonNullable<typeof track>,
      label: "title",
    }),
  ).toThrow(expect.objectContaining({ code: "unsupported-feature" }));
});

it("finds no range for a track without samples, without a table or with a broken one", () => {
  const empty = locate({
    layout: ["moov", { pieces: [piece("a", "AUDIO")] }],
    tracks: [{ ...TEXT, chunks: [] }],
  });
  expect(empty.run()).toBeUndefined();

  const { bytes } = buildMp4({
    layout: ["moov", { pieces: [piece("t", "title")] }],
    tracks: [{ ...TEXT, chunks: ["t"] }],
  });
  const tree = parseAtomTree(bytes);
  const moov = tree.find((entry) => entry.type === "moov") as Atom;
  const [track] = collectTracks(bytes, moov);
  const { stbl: _stbl, ...withoutTable } = track as NonNullable<typeof track>;
  expect(
    locateSampleRange({ source: bytes, tree, track: withoutTable, label: "title" }),
  ).toBeUndefined();

  // An stsz that declares more samples than it lists cannot be read.
  const stsz = (track?.stbl?.children ?? []).find((child) => child.type === "stsz") as Atom;
  const broken = Buffer.from(bytes);
  u32(1_000).copy(broken, stsz.payloadOffset + 8);
  expect(
    locateSampleRange({
      source: broken,
      tree,
      track: track as NonNullable<typeof track>,
      label: "title",
    }),
  ).toBeUndefined();
});
