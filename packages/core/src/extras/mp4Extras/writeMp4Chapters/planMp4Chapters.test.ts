import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { atom, buildMp4, type Mp4Spec, u32 } from "../../../../tests/helpers/buildMp4.js";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import type { ChapterInfo } from "../../../types.js";
import { planMp4Chapters } from "./planMp4Chapters.js";

const CHAPTERS: readonly ChapterInfo[] = [
  { id: "b", startMs: 1_000, endMs: 3_000, title: "Two" },
  { id: "a", startMs: 0, endMs: 1_000, title: "One" },
];

const piece = (key: string, text: string) => ({ key, bytes: Buffer.from(text, "latin1") });

/** What to write in a test, when it is not {@link CHAPTERS} without overwriting. */
type Request = { chapters?: readonly ChapterInfo[]; overwrite?: boolean };

/** Build a file and plan a chapter write for it. */
const plan = (spec: Mp4Spec, { chapters = CHAPTERS, overwrite = false }: Request = {}) => {
  const { bytes, offsets } = buildMp4(spec);
  const tree = parseAtomTree(bytes);
  const moov = tree.find((entry) => entry.type === "moov") as Atom;
  return {
    bytes,
    offsets,
    tree,
    moov,
    traks: (moov.children ?? []).filter((child) => child.type === "trak"),
    result: planMp4Chapters({
      source: bytes,
      tree,
      moov,
      chapters,
      overwriteChapterPictures: overwrite,
    }),
  };
};

const AUDIO = { id: 1, handler: "soun", entry: "mp4a", chunks: ["a"] };
const MDAT = { pieces: [piece("a", "AUDIO")] };

it("plans a new track for a file without chapters: next free ID, first audio track, front of mdat", () => {
  const { result, traks, tree } = plan({
    layout: ["moov", MDAT],
    tracks: [
      { id: 4, handler: "vide", entry: "avc1", chunks: [] },
      { ...AUDIO, id: 2 },
    ],
    movieTimescale: 48_000,
    movieTime: 123,
  });
  const mdat = tree.find((entry) => entry.type === "mdat") as Atom;
  expect(result.chapters.map((chapter) => chapter.title)).toEqual(["One", "Two"]);
  expect(result.removedTraks).toEqual([]);
  expect([...result.removedTrackIds]).toEqual([]);
  expect(result.track).toEqual({
    trackId: 5,
    referrer: traks[1],
    durationsMs: [1_000, 2_000],
    sampleSizes: [17, 17],
    movieTimescale: 48_000,
    creationTime: 123,
    modificationTime: 123,
    samples: { offset: mdat.payloadOffset, oldLength: 0, newLength: 34 },
  });
  expect(result.nextTrackId?.value).toBe(6);
  // One edit for the mdat size, one for the samples.
  expect(result.dataEdits.map((edit) => [edit.offset, edit.oldLength, edit.bytes.length])).toEqual([
    [mdat.offset, 4, 4],
    [mdat.payloadOffset, 0, 34],
  ]);
});

it("plans nothing beyond the Nero rebuild for an empty list on a file without QuickTime chapters", () => {
  const { result } = plan({ layout: ["moov", MDAT], tracks: [AUDIO] }, { chapters: [] });
  expect(result).toEqual({
    chapters: [],
    removedTraks: [],
    removedTrackIds: new Set(),
    dataEdits: [],
  });
});

it("removes the existing title track and reuses its ID and sample range", () => {
  const { result, traks, offsets } = plan({
    layout: ["moov", { pieces: [piece("a", "AUDIO"), piece("t", "old-titles")] }],
    tracks: [
      { ...AUDIO, tref: atom("chap", u32(2)) },
      { id: 2, handler: "text", entry: "text", chunks: ["t"] },
    ],
  });
  expect(result.removedTraks).toEqual([traks[1]]);
  expect([...result.removedTrackIds]).toEqual([2]);
  expect(result.track).toMatchObject({
    trackId: 2,
    referrer: traks[0],
    samples: { offset: offsets.t, oldLength: 10, newLength: 34 },
  });
  // Track 2 is taken again, so next_track_ID stays 3.
  expect(result.nextTrackId).toBeUndefined();
});

it("lowers next_track_ID when the removed chapter track was the latest one", () => {
  const { result } = plan(
    {
      layout: ["moov", { pieces: [piece("a", "AUDIO"), piece("t", "old-titles")] }],
      tracks: [
        { ...AUDIO, tref: atom("chap", u32(2)) },
        { id: 2, handler: "text", entry: "text", chunks: ["t"] },
      ],
    },
    { chapters: [] },
  );
  expect(result.track).toBeUndefined();
  expect(result.nextTrackId?.value).toBe(2);
});

it("rejects a file with chapter pictures unless overwriting is allowed", () => {
  const spec: Mp4Spec = {
    layout: [
      "moov",
      { pieces: [piece("a", "AUDIO"), piece("t", "old-titles"), piece("p", "JPEG")] },
    ],
    tracks: [
      { ...AUDIO, tref: atom("chap", u32(2, 3)) },
      { id: 2, handler: "text", entry: "text", chunks: ["t"] },
      { id: 3, handler: "vide", entry: "jpeg", chunks: ["p"] },
    ],
  };
  expect(() => plan(spec)).toThrow(
    expect.objectContaining({ name: "MmeError", code: "chapter-pictures-present" }),
  );
  expect(() => plan(spec, { chapters: [] })).toThrow(
    expect.objectContaining({ code: "chapter-pictures-present" }),
  );

  const { result, traks, offsets } = plan(spec, { overwrite: true });
  expect(result.removedTraks).toEqual([traks[1], traks[2]]);
  expect([...result.removedTrackIds]).toEqual([2, 3]);
  expect(result.track?.trackId).toBe(2);
  expect(result.nextTrackId?.value).toBe(3);
  // The picture samples are deleted, the title samples replaced.
  expect(
    result.dataEdits
      .filter((edit) => edit.oldLength !== 4 || edit.bytes.length !== 4)
      .map((edit) => [edit.offset, edit.oldLength, edit.bytes.length]),
  ).toEqual([
    [offsets.p, 4, 0],
    [offsets.t, 10, 34],
  ]);
});

it("falls back to the previous referrer, then to the first track, when there is no audio track", () => {
  const withReferrer = plan({
    layout: ["moov", { pieces: [piece("a", "VIDEO"), piece("t", "old-titles")] }],
    tracks: [
      { id: 1, handler: "hint", entry: "rtp ", chunks: [] },
      { id: 2, handler: "vide", entry: "avc1", chunks: ["a"], tref: atom("chap", u32(3)) },
      { id: 3, handler: "text", entry: "text", chunks: ["t"] },
    ],
  });
  expect(withReferrer.result.track?.referrer).toBe(withReferrer.traks[1]);

  const plain = plan({
    layout: ["moov", MDAT],
    tracks: [{ id: 1, handler: "vide", entry: "avc1", chunks: ["a"] }],
  });
  expect(plain.result.track?.referrer).toBe(plain.traks[0]);
});

it("rejects chapters for a file with no track to refer to them", () => {
  expect(() => plan({ layout: ["moov", MDAT], tracks: [] })).toThrow(
    expect.objectContaining({
      code: "unsupported-feature",
      message: expect.stringContaining("no track"),
    }),
  );
});

it("leaves next_track_ID alone when mvhd cannot hold it", () => {
  const bytes = Buffer.concat([
    atom("moov", atom("mvhd", u32(0, 0, 0, 600, 0)), atom("trak", atom("tkhd", u32(0, 0, 0, 1)))),
    atom("mdat", Buffer.from("AUDIO")),
  ]);
  const tree = parseAtomTree(bytes);
  const moov = tree[0] as Atom;
  const result = planMp4Chapters({
    source: bytes,
    tree,
    moov,
    chapters: CHAPTERS,
    overwriteChapterPictures: false,
  });
  expect(result.track?.trackId).toBe(2);
  expect(result.nextTrackId).toBeUndefined();
});

it("rejects a chapter track whose samples are the audio of another track", () => {
  expect(() =>
    plan({
      layout: ["moov", MDAT],
      tracks: [
        { ...AUDIO, tref: atom("chap", u32(2)) },
        { id: 2, handler: "text", entry: "text", chunks: ["a"] },
      ],
    }),
  ).toThrow(
    expect.objectContaining({
      code: "unsupported-feature",
      message: expect.stringContaining("overlap the data of another track"),
    }),
  );
});

it("rejects picture samples that alias the audio, even when overwriting is allowed", () => {
  expect(() =>
    plan(
      {
        layout: ["moov", { pieces: [piece("a", "AUDIO"), piece("t", "old-titles")] }],
        tracks: [
          { ...AUDIO, tref: atom("chap", u32(2, 3)) },
          { id: 2, handler: "text", entry: "text", chunks: ["t"] },
          { id: 3, handler: "vide", entry: "jpeg", chunks: ["a"] },
        ],
      },
      { overwrite: true },
    ),
  ).toThrow(expect.objectContaining({ code: "unsupported-feature" }));
});

it("rejects title and picture tracks that share their samples", () => {
  expect(() =>
    plan(
      {
        layout: ["moov", { pieces: [piece("a", "AUDIO"), piece("t", "old-titles")] }],
        tracks: [
          { ...AUDIO, tref: atom("chap", u32(2, 3)) },
          { id: 2, handler: "text", entry: "text", chunks: ["t"] },
          { id: 3, handler: "vide", entry: "jpeg", chunks: ["t"] },
        ],
      },
      { overwrite: true },
    ),
  ).toThrow(
    expect.objectContaining({
      code: "unsupported-feature",
      message: expect.stringContaining("share sample data"),
    }),
  );
});

it("rejects chapters when the largest track ID leaves no room for another", () => {
  expect(() =>
    plan({ layout: ["moov", MDAT], tracks: [{ ...AUDIO, id: 0xffff_ffff }], nextTrackId: 1 }),
  ).toThrow(
    expect.objectContaining({
      name: "MmeError",
      code: "unsupported-feature",
      message: expect.stringContaining("no track ID is left"),
    }),
  );
  // Removing chapters needs no new ID.
  expect(() =>
    plan(
      { layout: ["moov", MDAT], tracks: [{ ...AUDIO, id: 0xffff_ffff }], nextTrackId: 1 },
      { chapters: [] },
    ),
  ).not.toThrow();
});

it("removes every title track that any chap lists, replacing only the one that is read", () => {
  const { result, traks, offsets } = plan({
    layout: [
      "moov",
      {
        pieces: [
          piece("a", "AUDIO"),
          piece("t", "old-titles"),
          piece("x", "other"),
          piece("y", "third"),
        ],
      },
    ],
    tracks: [
      { ...AUDIO, tref: atom("chap", u32(2, 3)) },
      { id: 2, handler: "text", entry: "text", chunks: ["t"] },
      { id: 3, handler: "text", entry: "text", chunks: ["x"] },
      { id: 4, handler: "soun", entry: "mp4a", chunks: [], tref: atom("chap", u32(5)) },
      { id: 5, handler: "text", entry: "text", chunks: ["y"] },
    ],
  });
  expect(result.removedTraks).toEqual([traks[1], traks[2], traks[4]]);
  expect([...result.removedTrackIds]).toEqual([2, 3, 5]);
  expect(result.track).toMatchObject({ trackId: 5, samples: { offset: offsets.t, oldLength: 10 } });
  expect(
    result.dataEdits
      .filter((edit) => edit.oldLength !== 4 || edit.bytes.length !== 4)
      .map((edit) => [edit.offset, edit.oldLength, edit.bytes.length])
      .toSorted(([a = 0], [b = 0]) => a - b),
  ).toEqual([
    [offsets.t, 10, 34],
    [offsets.x, 5, 0],
    [offsets.y, 5, 0],
  ]);
});

it("protects the pictures a second referrer lists", () => {
  const spec: Mp4Spec = {
    layout: [
      "moov",
      { pieces: [piece("a", "AUDIO"), piece("t", "old-titles"), piece("p", "JPEG")] },
    ],
    tracks: [
      { ...AUDIO, tref: atom("chap", u32(2)) },
      { id: 2, handler: "text", entry: "text", chunks: ["t"] },
      { id: 3, handler: "soun", entry: "mp4a", chunks: [], tref: atom("chap", u32(4)) },
      { id: 4, handler: "vide", entry: "jpeg", chunks: ["p"] },
    ],
  };
  expect(() => plan(spec)).toThrow(expect.objectContaining({ code: "chapter-pictures-present" }));
  expect([...plan(spec, { overwrite: true }).result.removedTrackIds]).toEqual([2, 4]);
});
