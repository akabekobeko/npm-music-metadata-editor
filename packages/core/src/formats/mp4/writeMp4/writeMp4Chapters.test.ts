import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  atom,
  buildMp4,
  type Mp4Piece,
  type Mp4Spec,
  u32,
} from "../../../../tests/helpers/buildMp4.js";
import { readNeroChapters } from "../../../extras/mp4Extras/readNeroChapters.js";
import { collectTracks } from "../../../extras/mp4Extras/readQuickTimeChapters/collectTracks.js";
import { readQuickTimeChapters } from "../../../extras/mp4Extras/readQuickTimeChapters/readQuickTimeChapters.js";
import { readSampleTable } from "../../../extras/mp4Extras/readQuickTimeChapters/readSampleTable.js";
import type { ChapterInfo } from "../../../types.js";
import { findAtom } from "../atom/findAtom.js";
import { listBoxes } from "../atom/listBoxes.js";
import { parseAtomTree } from "../atom/parseAtomTree/parseAtomTree.js";
import type { Atom } from "../atom/types.js";
import { readMp4 } from "../readMp4/readMp4.js";
import { writeMp4 } from "./writeMp4.js";

const FIXTURE_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../tests/fixtures/mp4",
);

const loadFixture = async (name: string): Promise<Uint8Array> =>
  new Uint8Array(await readFile(resolve(FIXTURE_DIR, name)));

/** Chapters that follow each other without gaps, so they read back unchanged. */
const CHAPTERS: readonly ChapterInfo[] = [
  { id: "a", startMs: 0, endMs: 15_000, title: "Opening" },
  { id: "b", startMs: 15_000, endMs: 42_500, title: "第二章 Middle" },
  { id: "c", startMs: 42_500, endMs: 60_000, title: "Closing" },
];

/** {@link CHAPTERS} as a reader reports them. */
const READ_BACK = CHAPTERS.map((chapter, index) => ({ ...chapter, id: `chp${index + 1}` }));

/** Fixtures that carry chapters in some form and no chapter pictures. */
const CHAPTER_FIXTURES = [
  "chapters-nero-v0.mp4",
  "chapters-nero-v1.m4a",
  "chapters-quicktime.m4a",
  "chapters-quicktime-co64.m4a",
  "chapters-quicktime-moov-last.m4a",
  "chapters-quicktime-broken.m4a",
  "chapters-both.m4b",
  "chapters-both-mismatch.m4a",
] as const;

/** Parse a file and gather what the assertions below look at. */
const inspect = (bytes: Uint8Array) => {
  const tree = parseAtomTree(bytes);
  const moov = tree.find((entry) => entry.type === "moov") as Atom;
  const tracks = collectTracks(bytes, moov);
  return {
    tree,
    moov,
    tracks,
    nero: readNeroChapters(bytes, tree),
    quickTime: readQuickTimeChapters(bytes, tree),
    mdats: tree.filter((entry) => entry.type === "mdat"),
    nextTrackId: Buffer.from(bytes).readUInt32BE(
      (findAtom(tree, ["moov", "mvhd"]) as Atom).payloadOffset + 96,
    ),
  };
};

/** Read every sample of a track as Latin-1 text, through its sample table. */
const readSamples = (bytes: Uint8Array, trackId: number): string[] => {
  const track = inspect(bytes).tracks.find((entry) => entry.trackId === trackId);
  const table = readSampleTable(bytes, track?.stbl as Atom);
  if (!table.ok) {
    throw new Error(table.reason);
  }

  return table.samples.map(({ offset, size }) =>
    Buffer.from(bytes.subarray(offset, offset + size)).toString("latin1"),
  );
};

/** List the reference types inside a track's `tref`, e.g. `["tmcd", "chap"]`. */
const trefTypes = (bytes: Uint8Array, trackId: number): string[] | undefined => {
  const track = inspect(bytes).tracks.find((entry) => entry.trackId === trackId);
  const tref = track?.trak.children?.find((child) => child.type === "tref");
  return tref === undefined
    ? undefined
    : listBoxes({
        source: bytes,
        start: tref.payloadOffset,
        end: tref.payloadOffset + tref.payloadSize,
      }).boxes.map((box) => box.type);
};

/** Read every track ID of the first `chap` in a track's `tref`, past the reader's cap. */
const chapIds = (bytes: Uint8Array, trackId: number): number[] => {
  const track = inspect(bytes).tracks.find((entry) => entry.trackId === trackId);
  const tref = track?.trak.children?.find((child) => child.type === "tref") as Atom;
  const chap = listBoxes({
    source: bytes,
    start: tref.payloadOffset,
    end: tref.payloadOffset + tref.payloadSize,
  }).boxes.find((box) => box.type === "chap") as Atom;
  const view = Buffer.from(bytes);
  return Array.from({ length: chap.payloadSize / 4 }, (_, index) =>
    view.readUInt32BE(chap.payloadOffset + index * 4),
  );
};

/** An audio chunk holding recognisable text. */
const audio = (key: string, text: string): Mp4Piece => ({
  key,
  bytes: Buffer.from(text, "latin1"),
});

/** A chunk of chapter title samples (u16 length + title each, no `encd`). */
const titles = (key: string, ...texts: string[]): Mp4Piece => {
  const samples = texts.map((text) => {
    const body = Buffer.from(text, "utf8");
    const length = Buffer.alloc(2);
    length.writeUInt16BE(body.length, 0);
    return Buffer.concat([length, body]);
  });
  return {
    key,
    bytes: Buffer.concat(samples),
    sampleSizes: samples.map((sample) => sample.length),
  };
};

/** A synthetic file: one audio track in two chunks, `moov` first. */
const plainFile = (overrides: Partial<Mp4Spec> = {}) =>
  buildMp4({
    layout: ["moov", { pieces: [audio("a1", "AUDIO-ONE"), audio("a2", "AUDIO-TWO!")] }],
    tracks: [{ id: 1, handler: "soun", entry: "mp4a", chunks: ["a1", "a2"] }],
    ...overrides,
  });

/** A synthetic file with two QuickTime chapters stored between the audio chunks. */
const chapteredFile = (overrides: Partial<Mp4Spec> = {}) =>
  buildMp4({
    layout: [
      "moov",
      {
        pieces: [
          audio("a1", "AUDIO-ONE"),
          titles("t", "Old one", "Old two"),
          audio("a2", "AUDIO-TWO!"),
        ],
      },
    ],
    tracks: [
      { id: 1, handler: "soun", entry: "mp4a", chunks: ["a1", "a2"], tref: atom("chap", u32(2)) },
      { id: 2, handler: "text", entry: "text", chunks: ["t"], durations: [1_000, 2_000] },
    ],
    ...overrides,
  });

it("adds chapters in both forms to a file that has none", async () => {
  const source = await loadFixture("basic.m4a");
  const written = await writeMp4(source, { tag: {}, chapters: CHAPTERS });

  const reread = await readMp4(written);
  expect(reread.chapters).toEqual(READ_BACK);
  expect(reread.warnings).toBeUndefined();
  expect(reread.tag.title).toBe("MP4 basic");

  const { nero, quickTime } = inspect(written);
  expect(nero.chapters.map((chapter) => chapter.title)).toEqual(CHAPTERS.map(({ title }) => title));
  expect(nero.chapters.map((chapter) => chapter.startMs)).toEqual([0, 15_000, 42_500]);
  expect(quickTime.chapters).toEqual(
    CHAPTERS.map(({ startMs, endMs, title }) => ({ startMs, endMs, title })),
  );
});

/** The types of the children of `moov.udta`, in file order. */
const udtaChildren = (bytes: Uint8Array): string[] =>
  findAtom(parseAtomTree(bytes), ["moov", "udta"])?.children?.map((child) => child.type) ?? [];

it("writes chpl after meta, where CoreAudio still finds the gapless information", async () => {
  const source = await loadFixture("basic.m4a");
  expect(udtaChildren(source)).toEqual(["meta"]);

  const written = await writeMp4(source, { tag: {}, chapters: CHAPTERS });
  expect(udtaChildren(written)).toEqual(["meta", "chpl"]);

  // A tag-only write and a second chapter write keep `meta` first.
  const retagged = await writeMp4(written, { tag: { title: "Retagged" } });
  expect(udtaChildren(retagged)).toEqual(["meta", "chpl"]);
  const rewritten = await writeMp4(retagged, { tag: {}, chapters: CHAPTERS.slice(0, 2) });
  expect(udtaChildren(rewritten)).toEqual(["meta", "chpl"]);
  expect(udtaChildren(await writeMp4(rewritten, { tag: {}, chapters: [] }))).toEqual(["meta"]);
});

it("writes the tag change of the same call along with the chapters", async () => {
  const written = await writeMp4(await loadFixture("basic.m4a"), {
    tag: { title: "Renamed", artist: null },
    chapters: CHAPTERS,
  });
  const reread = await readMp4(written);
  expect(reread.tag.title).toBe("Renamed");
  expect(reread.tag.artist).toBeUndefined();
  expect(reread.tag.album).toBe("Phase4 Album");
  expect(reread.chapters).toHaveLength(3);
});

it.each(CHAPTER_FIXTURES)("replaces the chapters of %s in both forms", async (name) => {
  const written = await writeMp4(await loadFixture(name), { tag: {}, chapters: CHAPTERS });

  const reread = await readMp4(written);
  expect(reread.chapters).toEqual(READ_BACK);
  expect(reread.warnings).toBeUndefined();

  const { nero, quickTime, tracks } = inspect(written);
  expect(nero.chapters).toHaveLength(3);
  expect(quickTime.chapters).toHaveLength(3);
  expect(tracks.filter((track) => track.handlerType === "text")).toHaveLength(1);
});

it.each(
  // The broken fixture already reads as having no chapters; see the test on unchanged chapters.
  CHAPTER_FIXTURES.filter((name) => !name.includes("broken")),
)("removes every chapter of %s for an empty list", async (name) => {
  const written = await writeMp4(await loadFixture(name), { tag: {}, chapters: [] });

  expect((await readMp4(written)).chapters).toEqual([]);
  const { nero, quickTime, tracks, tree } = inspect(written);
  expect(nero.found).toBe(false);
  expect(quickTime.found).toBe(false);
  expect(findAtom(tree, ["moov", "udta", "chpl"])).toBeUndefined();
  expect(tracks.map((track) => track.handlerType)).toEqual(["soun"]);
  expect(trefTypes(written, 1)).toBeUndefined();
});

it.each(["basic.m4a", "with-picture.m4a"])(
  "gives back %s byte for byte after adding and then removing chapters",
  async (name) => {
    const source = await loadFixture(name);
    const added = await writeMp4(source, { tag: {}, chapters: CHAPTERS });
    expect(added.length).toBeGreaterThan(source.length);

    const removed = await writeMp4(added, { tag: {}, chapters: [] });
    expect(Buffer.compare(removed, source)).toBe(0);
  },
);

it("gives the file back after an add and a remove when moov comes last and mdat sizes vary", async () => {
  const { bytes } = plainFile({
    layout: [
      { pieces: [audio("a1", "AUDIO-ONE")], form: "large" },
      atom("free", Buffer.alloc(5)),
      { pieces: [audio("a2", "AUDIO-TWO!")] },
      "moov",
    ],
    udta: atom("udta", atom("meta", Buffer.alloc(4), atom("hdlr", Buffer.alloc(25)), atom("ilst"))),
  });
  // The writer normalises `meta`; compare against a write that changes nothing.
  const baseline = await writeMp4(bytes, { tag: {} });
  const added = await writeMp4(baseline, { tag: {}, chapters: CHAPTERS });
  const removed = await writeMp4(added, { tag: {}, chapters: [] });
  expect(Buffer.compare(removed, baseline)).toBe(0);
});

it.each([...CHAPTER_FIXTURES, "chapters-quicktime-pictures.m4a"])(
  "leaves the chapters of %s untouched when none are passed",
  async (name) => {
    const source = await loadFixture(name);
    const written = await writeMp4(source, {
      tag: { title: "A longer title that moves every offset" },
    });

    const before = inspect(source);
    const after = inspect(written);
    expect(after.nero).toEqual(before.nero);
    expect(after.quickTime).toEqual(before.quickTime);
    // Every chapter track is still there, with its samples. (The broken
    // fixture's table cannot be read, before or after.)
    const chapterTracks = name.includes("broken")
      ? []
      : before.tracks.filter((entry) => entry.handlerType !== "soun");
    expect(after.tracks.map((entry) => entry.trackId)).toEqual(
      before.tracks.map((entry) => entry.trackId),
    );
    for (const track of chapterTracks) {
      expect(readSamples(written, track.trackId as number)).toEqual(
        readSamples(source, track.trackId as number),
      );
    }

    const chplBefore = findAtom(before.tree, ["moov", "udta", "chpl"]);
    const chplAfter = findAtom(after.tree, ["moov", "udta", "chpl"]);
    expect(chplAfter === undefined).toBe(chplBefore === undefined);
    if (chplBefore !== undefined && chplAfter !== undefined) {
      expect(
        Buffer.compare(
          written.subarray(chplAfter.offset, chplAfter.offset + chplAfter.size),
          source.subarray(chplBefore.offset, chplBefore.offset + chplBefore.size),
        ),
      ).toBe(0);
    }
  },
);

it.each([...CHAPTER_FIXTURES, "chapters-quicktime-pictures.m4a", "basic.m4a"])(
  "does not touch the chapters of %s when handed the ones it already has",
  async (name) => {
    const source = await loadFixture(name);
    const { chapters } = await readMp4(source);
    const tag = { title: "Only the title changes" };
    // Chapter pictures and a broken sample table would reject a rewrite; none happens.
    const written = await writeMp4(source, { tag, chapters });
    expect(Buffer.compare(written, await writeMp4(source, { tag }))).toBe(0);
  },
);

it("saves a tag change to a file with interleaved chapter samples when the chapters are unchanged", async () => {
  const { bytes } = buildMp4({
    layout: [
      "moov",
      { pieces: [titles("t1", "Old one"), audio("a1", "AUDIO-ONE"), titles("t2", "Old two")] },
    ],
    tracks: [
      { id: 1, handler: "soun", entry: "mp4a", chunks: ["a1"], tref: atom("chap", u32(2)) },
      { id: 2, handler: "text", entry: "text", chunks: ["t1", "t2"], durations: [1_000, 2_000] },
    ],
  });
  const { chapters } = await readMp4(bytes);
  const written = await writeMp4(bytes, { tag: { title: "Renamed" }, chapters });
  const reread = await readMp4(written);
  expect(reread.tag.title).toBe("Renamed");
  expect(reread.chapters).toEqual(chapters);
});

it("rewrites the chapters as soon as one title, start or end differs", async () => {
  const source = await loadFixture("chapters-both.m4b");
  const { chapters } = await readMp4(source);
  const untouched = await writeMp4(source, { tag: {} });
  const edits: Array<(chapter: ChapterInfo) => ChapterInfo> = [
    (chapter) => ({ ...chapter, title: "Renamed" }),
    (chapter) => ({ ...chapter, startMs: chapter.startMs + 1 }),
    (chapter) => ({ ...chapter, endMs: chapter.endMs - 1 }),
  ];
  for (const edit of edits) {
    const changed = chapters.map((chapter, index) => (index === 1 ? edit(chapter) : chapter));
    const written = await writeMp4(source, { tag: {}, chapters: changed });
    expect(Buffer.compare(written, untouched)).not.toBe(0);
  }
});

it("caps only the Nero form at 255 chapters", async () => {
  const many = Array.from({ length: 300 }, (_, index) => ({
    id: `c${index}`,
    startMs: index * 1_000,
    endMs: (index + 1) * 1_000,
    title: `Chapter ${index + 1}`,
  }));
  const written = await writeMp4(await loadFixture("basic.m4a"), { tag: {}, chapters: many });

  const { nero, quickTime } = inspect(written);
  expect(nero.chapters).toHaveLength(255);
  expect(nero.warnings).toEqual([]);
  expect(quickTime.chapters).toHaveLength(300);

  const reread = await readMp4(written);
  expect(reread.chapters).toHaveLength(300);
  expect(reread.chapters[299]).toMatchObject({
    startMs: 299_000,
    endMs: 300_000,
    title: "Chapter 300",
  });
  // The two forms no longer agree in count, which the reader reports.
  expect(reread.warnings?.map((warning) => warning.code)).toEqual(["mp4-chapter-mismatch"]);
});

it("cuts a long multi-byte title at a character boundary in the Nero form only", async () => {
  const title = "章".repeat(100); // 300 bytes of UTF-8
  const written = await writeMp4(await loadFixture("basic.m4a"), {
    tag: {},
    chapters: [{ id: "a", startMs: 0, endMs: 1_000, title }],
  });

  const { nero, quickTime } = inspect(written);
  expect(nero.chapters[0]?.title).toBe("章".repeat(85));
  expect(nero.warnings).toEqual([]);
  expect(quickTime.chapters[0]?.title).toBe(title);
});

it("writes the leaf chapters of a hierarchy, ordered by start time", async () => {
  const written = await writeMp4(await loadFixture("basic.m4a"), {
    tag: {},
    chapters: [
      { id: "late", startMs: 2_000, endMs: 3_000, title: "Late" },
      {
        id: "part",
        startMs: 0,
        endMs: 2_000,
        title: "Part",
        subChapters: [
          { id: "s2", startMs: 1_000, endMs: 2_000, title: "Second" },
          { id: "s1", startMs: 0, endMs: 1_000, title: "First" },
        ],
      },
    ],
  });
  expect((await readMp4(written)).chapters.map((chapter) => chapter.title)).toEqual([
    "First",
    "Second",
    "Late",
  ]);
});

it("stretches a chapter over the gap before the next one and keeps an untitled chapter", async () => {
  const written = await writeMp4(await loadFixture("basic.m4a"), {
    tag: {},
    chapters: [
      { id: "a", startMs: 0, endMs: 1_000, title: "One" },
      { id: "b", startMs: 4_000, endMs: 4_000 },
      { id: "c", startMs: 4_000, endMs: 6_000, title: "Three" },
    ],
  });
  // The middle chapter has no length and lasts 1 ms, which pushes the next one.
  expect(inspect(written).quickTime.chapters).toEqual([
    { startMs: 0, endMs: 4_000, title: "One" },
    { startMs: 4_000, endMs: 4_001, title: "" },
    { startMs: 4_001, endMs: 6_001, title: "Three" },
  ]);
  expect(inspect(written).nero.chapters.map((chapter) => chapter.startMs)).toEqual([
    0, 4_000, 4_000,
  ]);
});

it("keeps the real start of a late first chapter in the Nero form only", async () => {
  const written = await writeMp4(await loadFixture("basic.m4a"), {
    tag: {},
    chapters: [
      { id: "a", startMs: 5_000, endMs: 8_000, title: "One" },
      { id: "b", startMs: 8_000, endMs: 9_000, title: "Two" },
    ],
  });
  const { nero, quickTime } = inspect(written);
  expect(nero.chapters.map((chapter) => chapter.startMs)).toEqual([5_000, 8_000]);
  // A text track has no start times: its first sample always begins at 0.
  expect(quickTime.chapters.map((chapter) => chapter.startMs)).toEqual([0, 3_000]);
});

it("refuses to rewrite chapters when the file has chapter pictures", async () => {
  const source = await loadFixture("chapters-quicktime-pictures.m4a");
  for (const chapters of [CHAPTERS, []]) {
    await expect(
      writeMp4(source, { tag: { title: "Not written either" }, chapters }),
    ).rejects.toMatchObject({ name: "MmeError", code: "chapter-pictures-present" });
    await expect(
      writeMp4(source, { tag: {}, chapters, overwriteChapterPictures: false }),
    ).rejects.toMatchObject({ code: "chapter-pictures-present" });
  }
});

it("removes the chapter pictures when overwriting them is allowed", async () => {
  const source = await loadFixture("chapters-quicktime-pictures.m4a");
  expect(inspect(source).quickTime.pictureTrackIds).toEqual([3]);

  const written = await writeMp4(source, {
    tag: {},
    chapters: CHAPTERS,
    overwriteChapterPictures: true,
  });
  const reread = await readMp4(written);
  expect(reread.chapters).toEqual(READ_BACK);
  expect(reread.warnings).toBeUndefined();

  const { tracks, quickTime, nextTrackId } = inspect(written);
  expect(tracks.map((track) => [track.trackId, track.handlerType])).toEqual([
    [1, "soun"],
    [2, "text"],
  ]);
  expect(quickTime.pictureTrackIds).toEqual([]);
  expect(tracks[0]?.chapterTrackIds).toEqual([2]);
  expect(nextTrackId).toBe(3);
  // The picture samples (3 × SOI/EOI) are gone from mdat as well.
  expect(Buffer.from(written).includes(Buffer.from("ffd8ffd9", "hex"))).toBe(false);
});

it("removes the chapter pictures together with the chapters for an empty list", async () => {
  const written = await writeMp4(await loadFixture("chapters-quicktime-pictures.m4a"), {
    tag: {},
    chapters: [],
    overwriteChapterPictures: true,
  });
  const { tracks, mdats, nextTrackId } = inspect(written);
  expect(tracks.map((track) => track.handlerType)).toEqual(["soun"]);
  expect(nextTrackId).toBe(2);
  // Only the four audio bytes are left.
  expect(mdats.map((mdat) => mdat.payloadSize)).toEqual([4]);
});

it("ignores overwriteChapterPictures when the file has no chapter pictures", async () => {
  const source = await loadFixture("chapters-quicktime.m4a");
  const plain = await writeMp4(source, { tag: {}, chapters: CHAPTERS });
  const allowed = await writeMp4(source, {
    tag: {},
    chapters: CHAPTERS,
    overwriteChapterPictures: true,
  });
  expect(Buffer.compare(allowed, plain)).toBe(0);
});

it("puts the title samples at the front of the first mdat and moves the audio behind them", async () => {
  const { bytes } = plainFile({
    layout: [
      "moov",
      { pieces: [audio("a1", "AUDIO-ONE")] },
      atom("free", Buffer.alloc(7)),
      { pieces: [audio("a2", "AUDIO-TWO!")] },
    ],
    tracks: [
      { id: 5, handler: "soun", entry: "mp4a", chunks: ["a1", "a2"], tref: atom("tmcd", u32(9)) },
    ],
  });
  const before = inspect(bytes);
  const written = await writeMp4(bytes, { tag: {}, chapters: CHAPTERS });
  const after = inspect(written);

  // The audio chunks are still found through the sample table.
  expect(readSamples(written, 5)).toEqual(["AUDIO-ONE", "AUDIO-TWO!"]);
  expect(after.tracks.map((track) => [track.trackId, track.handlerType])).toEqual([
    [5, "soun"],
    [6, "text"],
  ]);
  expect(after.nextTrackId).toBe(7);
  // The existing reference stays, `chap` is appended to the same tref.
  expect(trefTypes(written, 5)).toEqual(["tmcd", "chap"]);
  expect(after.tracks[0]?.chapterTrackIds).toEqual([6]);

  const samples = readSamples(written, 6);
  const inserted = samples.reduce((sum, sample) => sum + sample.length, 0);
  expect(samples[0]?.slice(2, 9)).toBe("Opening");
  expect(after.mdats.map((mdat) => mdat.payloadSize)).toEqual([
    (before.mdats[0]?.payloadSize ?? 0) + inserted,
    before.mdats[1]?.payloadSize,
  ]);
  const text = after.tracks.find((track) => track.trackId === 6);
  const table = readSampleTable(written, text?.stbl as Atom);
  expect(table.ok && table.samples[0]?.offset).toBe(after.mdats[0]?.payloadOffset);
  expect((await readMp4(written)).chapters).toEqual(READ_BACK);
});

it("moves only the audio behind the insertion when moov comes last", async () => {
  const { bytes, offsets } = plainFile({
    layout: [{ pieces: [audio("a1", "AUDIO-ONE"), audio("a2", "AUDIO-TWO!")] }, "moov"],
  });
  const written = await writeMp4(bytes, { tag: { title: "Grows moov too" }, chapters: CHAPTERS });

  expect(readSamples(written, 1)).toEqual(["AUDIO-ONE", "AUDIO-TWO!"]);
  const inserted = readSamples(written, 2).reduce((sum, sample) => sum + sample.length, 0);
  const audioTrack = inspect(written).tracks[0];
  const table = readSampleTable(written, audioTrack?.stbl as Atom);
  expect(table.ok && table.samples.map((sample) => sample.offset)).toEqual([
    (offsets.a1 ?? 0) + inserted,
    (offsets.a2 ?? 0) + inserted,
  ]);
  expect((await readMp4(written)).chapters).toEqual(READ_BACK);
});

it.each([
  { label: "a 64-bit size", form: "large", headerSize: 16 },
  { label: "a size of 0", form: "toEnd", headerSize: 8 },
] as const)("keeps an mdat with $label in its own form", async ({ form, headerSize }) => {
  const { bytes } = plainFile({
    layout: ["moov", { pieces: [audio("a1", "AUDIO-ONE"), audio("a2", "AUDIO-TWO!")], form }],
  });
  const written = await writeMp4(bytes, { tag: {}, chapters: CHAPTERS });

  const mdat = inspect(written).mdats[0] as Atom;
  const view = Buffer.from(written);
  expect(mdat.headerSize).toBe(headerSize);
  expect(view.readUInt32BE(mdat.offset)).toBe(form === "large" ? 1 : 0);
  expect(mdat.offset + mdat.size).toBe(written.length);
  if (form === "large") {
    expect(view.readBigUInt64BE(mdat.offset + 8)).toBe(BigInt(mdat.size));
  }

  expect(readSamples(written, 1)).toEqual(["AUDIO-ONE", "AUDIO-TWO!"]);
  expect((await readMp4(written)).chapters).toEqual(READ_BACK);
});

it("replaces existing title samples where they are, between the audio chunks", async () => {
  const { bytes, offsets } = chapteredFile();
  expect(inspect(bytes).quickTime.chapters.map((chapter) => chapter.title)).toEqual([
    "Old one",
    "Old two",
  ]);

  const written = await writeMp4(bytes, { tag: {}, chapters: CHAPTERS });
  expect(readSamples(written, 1)).toEqual(["AUDIO-ONE", "AUDIO-TWO!"]);
  expect(Buffer.from(written).includes(Buffer.from("Old one"))).toBe(false);
  expect((await readMp4(written)).chapters).toEqual(READ_BACK);

  // The first audio chunk did not move within mdat; the new samples follow it.
  const after = inspect(written);
  const moovGrowth = after.moov.size - inspect(bytes).moov.size;
  const text = after.tracks.find((track) => track.handlerType === "text");
  const table = readSampleTable(written, text?.stbl as Atom);
  expect(table.ok && table.samples[0]?.offset).toBe((offsets.t ?? 0) + moovGrowth);
  // The freed ID is used again, and the reference is replaced rather than added to.
  expect(text?.trackId).toBe(2);
  expect(after.tracks[0]?.chapterTrackIds).toEqual([2]);
  expect(after.nextTrackId).toBe(3);
});

it("replaces title samples that live in a later mdat without touching the first one", async () => {
  const { bytes } = chapteredFile({
    layout: [
      "moov",
      { pieces: [audio("a1", "AUDIO-ONE")] },
      { pieces: [titles("t", "Old one", "Old two"), audio("a2", "AUDIO-TWO!")], form: "large" },
    ],
  });
  const before = inspect(bytes);
  const written = await writeMp4(bytes, { tag: {}, chapters: [] });
  const after = inspect(written);

  expect(readSamples(written, 1)).toEqual(["AUDIO-ONE", "AUDIO-TWO!"]);
  expect(after.mdats.map((mdat) => mdat.payloadSize)).toEqual([
    before.mdats[0]?.payloadSize,
    "AUDIO-TWO!".length,
  ]);
  expect(after.tracks.map((track) => track.handlerType)).toEqual(["soun"]);
});

it("carries the edit list of the replaced chapter track over to the new one", async () => {
  const edts = atom("edts", atom("elst", u32(0, 1, 3_000, 0, 0x0001_0000)));
  const { bytes } = chapteredFile({
    tracks: [
      { id: 1, handler: "soun", entry: "mp4a", chunks: ["a1", "a2"], tref: atom("chap", u32(2)) },
      { id: 2, handler: "text", entry: "text", chunks: ["t"], durations: [1_000, 2_000], edts },
    ],
  });
  const written = await writeMp4(bytes, { tag: {}, chapters: CHAPTERS });
  const text = inspect(written).tracks.find((track) => track.handlerType === "text");
  const kept = text?.trak.children?.find((child) => child.type === "edts") as Atom;
  expect(Buffer.compare(written.subarray(kept.offset, kept.offset + kept.size), edts)).toBe(0);
  expect(text?.trak.children?.map((child) => child.type)).toEqual(["tkhd", "edts", "mdia"]);
});

it("never lowers a next_track_ID that was already ahead of the tracks", async () => {
  const { bytes } = plainFile({ nextTrackId: 40 });
  const added = await writeMp4(bytes, { tag: {}, chapters: CHAPTERS });
  expect(inspect(added).nextTrackId).toBe(40);
  expect(inspect(added).tracks.map((track) => track.trackId)).toEqual([1, 2]);
  expect(inspect(await writeMp4(added, { tag: {}, chapters: [] })).nextTrackId).toBe(40);
});

it("places the chapter track right before udta", async () => {
  const written = await writeMp4(await loadFixture("basic.m4a"), { tag: {}, chapters: CHAPTERS });
  expect(inspect(written).moov.children?.map((child) => child.type)).toEqual([
    "mvhd",
    "trak",
    "trak",
    "udta",
  ]);
});

it("refers to the chapters from the first audio track, whichever track did before", async () => {
  const { bytes } = buildMp4({
    layout: [
      "moov",
      { pieces: [audio("v", "VIDEO"), titles("t", "Old"), audio("a1", "AUDIO-ONE")] },
    ],
    tracks: [
      { id: 1, handler: "vide", entry: "avc1", chunks: ["v"], tref: atom("chap", u32(3)) },
      { id: 2, handler: "soun", entry: "mp4a", chunks: ["a1"] },
      { id: 3, handler: "text", entry: "text", chunks: ["t"], durations: [1_000] },
    ],
  });
  const written = await writeMp4(bytes, { tag: {}, chapters: CHAPTERS });
  const { tracks } = inspect(written);
  expect(tracks.map((track) => [track.trackId, track.chapterTrackIds])).toEqual([
    [1, []],
    [2, [3]],
    [3, []],
  ]);
  expect(trefTypes(written, 1)).toBeUndefined();
  expect(readSamples(written, 1)).toEqual(["VIDEO"]);
  expect(readSamples(written, 2)).toEqual(["AUDIO-ONE"]);
});

it("refuses to rewrite chapters when the file has chapter pictures in PNG", async () => {
  const { bytes } = buildMp4({
    layout: [
      "moov",
      { pieces: [audio("a1", "AUDIO-ONE"), titles("t", "Old"), audio("p", "PNG!")] },
    ],
    tracks: [
      { id: 1, handler: "soun", entry: "mp4a", chunks: ["a1"], tref: atom("chap", u32(2, 3)) },
      { id: 2, handler: "text", entry: "text", chunks: ["t"], durations: [1_000] },
      { id: 3, handler: "vide", entry: "png ", chunks: ["p"] },
    ],
  });
  expect((await readMp4(bytes)).warnings?.map((warning) => warning.code)).toEqual([
    "mp4-chapter-pictures",
  ]);
  await expect(writeMp4(bytes, { tag: {}, chapters: CHAPTERS })).rejects.toMatchObject({
    name: "MmeError",
    code: "chapter-pictures-present",
  });

  const written = await writeMp4(bytes, {
    tag: {},
    chapters: CHAPTERS,
    overwriteChapterPictures: true,
  });
  const { tracks } = inspect(written);
  expect(tracks.map((track) => [track.trackId, track.handlerType])).toEqual([
    [1, "soun"],
    [2, "text"],
  ]);
  expect(tracks[0]?.chapterTrackIds).toEqual([2]);
  expect(readSamples(written, 1)).toEqual(["AUDIO-ONE"]);
  expect((await readMp4(written)).warnings).toBeUndefined();
});

it("keeps a referenced track that is neither titles nor pictures, and its place in chap", async () => {
  const { bytes } = buildMp4({
    layout: [
      "moov",
      { pieces: [audio("a1", "AUDIO-ONE"), titles("t", "Old"), audio("v", "PREVIEW")] },
    ],
    tracks: [
      { id: 1, handler: "soun", entry: "mp4a", chunks: ["a1"], tref: atom("chap", u32(2, 3)) },
      { id: 2, handler: "text", entry: "text", chunks: ["t"], durations: [1_000] },
      { id: 3, handler: "vide", entry: "avc1", chunks: ["v"] },
    ],
  });
  expect((await readMp4(bytes)).warnings).toBeUndefined();

  const written = await writeMp4(bytes, { tag: {}, chapters: CHAPTERS });
  const replaced = inspect(written);
  expect(replaced.tracks.map((track) => [track.trackId, track.handlerType])).toEqual([
    [1, "soun"],
    [3, "vide"],
    [4, "text"],
  ]);
  // The new title track comes first; the video track is still listed.
  expect(replaced.tracks[0]?.chapterTrackIds).toEqual([4, 3]);
  expect(readSamples(written, 1)).toEqual(["AUDIO-ONE"]);
  expect(readSamples(written, 3)).toEqual(["PREVIEW"]);
  expect((await readMp4(written)).chapters).toEqual(READ_BACK);

  const cleared = await writeMp4(written, { tag: {}, chapters: [] });
  expect(inspect(cleared).tracks.map((track) => [track.trackId, track.chapterTrackIds])).toEqual([
    [1, [3]],
    [3, []],
  ]);
  expect(readSamples(cleared, 3)).toEqual(["PREVIEW"]);
});

it("keeps the tracks a chap lists past the 64 IDs the reader looks at", async () => {
  // 63 IDs no track carries, then the title track, then a picture track as the 65th ID.
  const filler = Array.from({ length: 63 }, (_, index) => 1_000 + index);
  const { bytes } = buildMp4({
    layout: [
      "moov",
      { pieces: [audio("a1", "AUDIO-ONE"), titles("t", "Old"), audio("p", "JPEG")] },
    ],
    tracks: [
      {
        id: 1,
        handler: "soun",
        entry: "mp4a",
        chunks: ["a1"],
        tref: atom("chap", u32(...filler, 2, 3)),
      },
      { id: 2, handler: "text", entry: "text", chunks: ["t"], durations: [1_000] },
      { id: 3, handler: "vide", entry: "jpeg", chunks: ["p"] },
    ],
  });
  const written = await writeMp4(bytes, { tag: {}, chapters: CHAPTERS });
  const { tracks } = inspect(written);
  expect(tracks.map((track) => [track.trackId, track.handlerType])).toEqual([
    [1, "soun"],
    [3, "vide"],
    [4, "text"],
  ]);
  expect(readSamples(written, 3)).toEqual(["JPEG"]);
  // `chapterTrackIds` holds the first 64: the new ID, then the 63 fillers. The
  // picture track is the 65th and is still in the box.
  expect(tracks[0]?.chapterTrackIds).toEqual([4, ...filler]);
  expect(chapIds(written, 1)).toEqual([4, ...filler, 3]);
  expect((await readMp4(written)).chapters).toEqual(READ_BACK);
});

it("removes a title track listed past the 64 IDs the reader looks at, so it cannot come back", async () => {
  // 63 IDs no track carries sit between two title tracks: the second is the 65th ID.
  const filler = Array.from({ length: 63 }, (_, index) => 1_000 + index);
  const { bytes } = buildMp4({
    layout: [
      "moov",
      { pieces: [audio("a1", "AUDIO-ONE"), titles("t", "Old"), titles("h", "Hidden")] },
    ],
    tracks: [
      {
        id: 1,
        handler: "soun",
        entry: "mp4a",
        chunks: ["a1"],
        tref: atom("chap", u32(2, ...filler, 3)),
      },
      { id: 2, handler: "text", entry: "text", chunks: ["t"], durations: [1_000] },
      { id: 3, handler: "text", entry: "text", chunks: ["h"], durations: [1_000] },
    ],
  });
  expect((await readMp4(bytes)).chapters.map((chapter) => chapter.title)).toEqual(["Old"]);

  const replaced = await writeMp4(bytes, { tag: {}, chapters: CHAPTERS });
  expect(inspect(replaced).tracks.map((track) => [track.trackId, track.handlerType])).toEqual([
    [1, "soun"],
    [2, "text"],
  ]);
  expect(chapIds(replaced, 1)).toEqual([2, ...filler]);
  expect((await readMp4(replaced)).chapters).toEqual(READ_BACK);

  // Removing the chapters moves the remaining IDs up; no title track is left to find.
  const cleared = await writeMp4(replaced, { tag: {}, chapters: [] });
  expect((await readMp4(cleared)).chapters).toEqual([]);
  expect(inspect(cleared).tracks.map((track) => track.trackId)).toEqual([1]);
  expect(readSamples(cleared, 1)).toEqual(["AUDIO-ONE"]);
});

it("removes a title track that only a second chap box lists", async () => {
  const { bytes } = buildMp4({
    layout: [
      "moov",
      { pieces: [audio("a1", "AUDIO-ONE"), titles("t", "Old"), titles("h", "Hidden")] },
    ],
    tracks: [
      {
        id: 1,
        handler: "soun",
        entry: "mp4a",
        chunks: ["a1"],
        tref: Buffer.concat([atom("chap", u32(2)), atom("chap", u32(3))]),
      },
      { id: 2, handler: "text", entry: "text", chunks: ["t"], durations: [1_000] },
      { id: 3, handler: "text", entry: "text", chunks: ["h"], durations: [1_000] },
    ],
  });
  const cleared = await writeMp4(bytes, { tag: {}, chapters: [] });
  expect((await readMp4(cleared)).chapters).toEqual([]);
  expect(inspect(cleared).tracks.map((track) => track.trackId)).toEqual([1]);
  expect(trefTypes(cleared, 1)).toBeUndefined();
  expect(readSamples(cleared, 1)).toEqual(["AUDIO-ONE"]);
});

it("rejects a file whose chapter samples are interleaved with audio", async () => {
  const { bytes } = buildMp4({
    layout: [
      "moov",
      { pieces: [titles("t1", "Old one"), audio("a1", "AUDIO-ONE"), titles("t2", "Old two")] },
    ],
    tracks: [
      { id: 1, handler: "soun", entry: "mp4a", chunks: ["a1"], tref: atom("chap", u32(2)) },
      { id: 2, handler: "text", entry: "text", chunks: ["t1", "t2"], durations: [1_000, 2_000] },
    ],
  });
  expect(inspect(bytes).quickTime.chapters).toHaveLength(2);
  for (const chapters of [CHAPTERS, []]) {
    await expect(writeMp4(bytes, { tag: { title: "x" }, chapters })).rejects.toMatchObject({
      name: "MmeError",
      code: "unsupported-feature",
      message: expect.stringContaining("not stored contiguously"),
    });
  }

  // Without chapters the same file is written as before.
  expect((await readMp4(await writeMp4(bytes, { tag: { title: "x" } }))).chapters).toHaveLength(2);
});

it("rejects adding chapters to a file without mdat, but still removes Nero chapters from it", async () => {
  const chpl = atom(
    "chpl",
    Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 1]),
    Buffer.alloc(8),
    Buffer.from([1, 0x41]),
  );
  const { bytes } = buildMp4({ layout: ["moov"], tracks: [], udta: atom("udta", chpl) });
  expect(inspect(bytes).nero.chapters).toHaveLength(1);

  await expect(writeMp4(bytes, { tag: {}, chapters: CHAPTERS })).rejects.toMatchObject({
    code: "unsupported-feature",
    message: expect.stringContaining("no mdat"),
  });
  const cleared = await writeMp4(bytes, { tag: {}, chapters: [] });
  expect(inspect(cleared).nero.found).toBe(false);
});

it("rejects QuickTime chapters for a fragmented file", async () => {
  const { bytes } = plainFile({
    layout: ["moov", atom("moof", atom("mfhd", u32(0, 1))), { pieces: [audio("a1", "AUDIO-ONE")] }],
    tracks: [{ id: 1, handler: "soun", entry: "mp4a", chunks: ["a1"] }],
  });
  await expect(writeMp4(bytes, { tag: {}, chapters: CHAPTERS })).rejects.toMatchObject({
    code: "unsupported-feature",
    message: expect.stringContaining("fragmented"),
  });
  // Nothing has to move for an empty list, so that one goes through.
  expect((await readMp4(await writeMp4(bytes, { tag: {}, chapters: [] }))).chapters).toEqual([]);
});

it("rejects chapters that span more than a chapter track can express", async () => {
  await expect(
    writeMp4(await loadFixture("basic.m4a"), {
      tag: {},
      chapters: [{ id: "a", startMs: 0, endMs: 0x1_0000_0000, title: "Too long" }],
    }),
  ).rejects.toMatchObject({ name: "MmeError", code: "invalid-tag" });
});

it("writes the same bytes for the same input", async () => {
  const source = await loadFixture("basic.m4a");
  const first = await writeMp4(source, { tag: {}, chapters: CHAPTERS });
  const second = await writeMp4(source, { tag: {}, chapters: CHAPTERS });
  expect(Buffer.compare(first, second)).toBe(0);
  // Writing the chapters it already has changes nothing either.
  expect(Buffer.compare(await writeMp4(first, { tag: {}, chapters: CHAPTERS }), first)).toBe(0);
});

it("patches only the mvhd it read next_track_ID from when moov holds a second one", async () => {
  // moov comes last, so growing it by hand moves nothing else.
  const { bytes } = plainFile({
    layout: [{ pieces: [audio("a1", "AUDIO-ONE"), audio("a2", "AUDIO-TWO!")] }, "moov"],
  });
  const moov = parseAtomTree(bytes).find((entry) => entry.type === "moov") as Atom;
  const stray = atom("mvhd", Buffer.alloc(100, 0xee));
  const source = Buffer.concat([bytes, stray]);
  source.writeUInt32BE(moov.size + stray.length, moov.offset);

  const written = await writeMp4(source, { tag: {}, chapters: CHAPTERS });
  expect(Buffer.from(written).includes(stray)).toBe(true);
  expect((await readMp4(written)).chapters.map((chapter) => chapter.title)).toEqual(
    CHAPTERS.map((chapter) => chapter.title),
  );
});

it("removes the chapters of every referrer and every listed text track for an empty list", async () => {
  const { bytes } = buildMp4({
    layout: [
      "moov",
      {
        pieces: [
          audio("a1", "AUDIO-ONE"),
          titles("t", "One"),
          titles("x", "Other"),
          titles("y", "Third"),
        ],
      },
    ],
    tracks: [
      { id: 1, handler: "soun", entry: "mp4a", chunks: ["a1"], tref: atom("chap", u32(2, 3)) },
      { id: 2, handler: "text", entry: "text", chunks: ["t"], durations: [1_000] },
      { id: 3, handler: "text", entry: "text", chunks: ["x"], durations: [1_000] },
      { id: 4, handler: "soun", entry: "mp4a", chunks: [], tref: atom("chap", u32(5)) },
      { id: 5, handler: "text", entry: "text", chunks: ["y"], durations: [1_000] },
    ],
  });
  expect((await readMp4(bytes)).chapters).toHaveLength(1);

  const cleared = await writeMp4(bytes, { tag: {}, chapters: [] });
  const after = inspect(cleared);
  expect(after.tracks.map((track) => track.trackId)).toEqual([1, 4]);
  expect(after.tracks.every((track) => track.chapterTrackIds.length === 0)).toBe(true);
  expect((await readMp4(cleared)).chapters).toEqual([]);
  expect(Buffer.from(cleared).includes(Buffer.from("Other"))).toBe(false);
  expect(Buffer.from(cleared).includes(Buffer.from("Third"))).toBe(false);
  expect(Buffer.from(cleared).includes(Buffer.from("AUDIO-ONE"))).toBe(true);
});

it("converts the edit list of a replaced chapter track that ran at another timescale", async () => {
  const { bytes } = chapteredFile({
    tracks: [
      { id: 1, handler: "soun", entry: "mp4a", chunks: ["a1", "a2"], tref: atom("chap", u32(2)) },
      {
        id: 2,
        handler: "text",
        entry: "text",
        chunks: ["t"],
        timescale: 48_000,
        durations: [48_000, 96_000],
        edts: atom("edts", atom("elst", u32(0, 1, 3_000, 48_000, 0x0001_0000))),
      },
    ],
  });
  const written = await writeMp4(bytes, { tag: {}, chapters: CHAPTERS });
  const text = inspect(written).tracks.find((track) => track.handlerType === "text");
  const kept = text?.trak.children?.find((child) => child.type === "edts") as Atom;
  expect(text?.timescale).toBe(1_000);
  expect(
    Buffer.compare(
      written.subarray(kept.offset, kept.offset + kept.size),
      atom("edts", atom("elst", u32(0, 1, 3_000, 1_000, 0x0001_0000))),
    ),
  ).toBe(0);
});
