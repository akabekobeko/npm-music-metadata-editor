import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { findMp3AudioStart } from "../../formats/mp3/readMp3/findMp3AudioStart.js";
// Importing mme registers the ID3v2-backed formats as a side effect.
import { readMetadata, writeMetadata } from "../../mme.js";
import { parseId3v2 } from "../../tags/id3v2/parseId3v2/parseId3v2.js";
import type { Id3v2Frame, Id3v2Tag } from "../../tags/id3v2/types.js";
import { writeId3v2 } from "../../tags/id3v2/writeId3v2/writeId3v2.js";
import type { ChapterInfo, WriteOptions } from "../../types.js";
import { buildCtoc } from "../chapter/converters/buildCtoc.js";
import { chapterToChap } from "../chapter/converters/chapterToChap.js";
import { matchesId3v2Chapters } from "./matchesId3v2Chapters.js";

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Leaf chapters of the nested table of contents built by {@link nestedFrames}. */
const CHAPTERS: readonly ChapterInfo[] = [
  { id: "ch1", startMs: 0, endMs: 1000, title: "Intro", url: "https://example.com/intro" },
  {
    id: "ch2",
    startMs: 1000,
    endMs: 3000,
    title: "Part 1",
    picture: { mimeType: "image/png", kind: 0, description: "", data: PNG_SIGNATURE },
  },
  { id: "ch3", startMs: 3000, endMs: 5000, title: "Part 2" },
];

/** `CHAP` frames plus a top-level `CTOC` that lists `ch1` and a nested `CTOC` of `ch2` / `ch3`. */
const nestedFrames = (majorVersion: 3 | 4): Id3v2Frame[] => [
  ...CHAPTERS.map((chapter) => chapterToChap({ chapter, majorVersion })),
  buildCtoc({
    id: "toc",
    childElementIds: ["ch1", "main"],
    isTopLevel: true,
    ordered: true,
    majorVersion,
  }),
  buildCtoc({
    id: "main",
    childElementIds: ["ch2", "ch3"],
    isTopLevel: false,
    ordered: true,
    description: "Main part",
    majorVersion,
  }),
];

/** Parse a tag holding {@link nestedFrames}. */
const nestedTag = (majorVersion: 3 | 4): Id3v2Tag => {
  const tag = parseId3v2(
    writeId3v2({ majorVersion, tag: {}, preserveFrames: nestedFrames(majorVersion) }),
  );
  if (tag === undefined) {
    throw new Error("nestedTag: the tag did not parse");
  }

  return tag;
};

const matches = (chapters: readonly ChapterInfo[]): boolean =>
  matchesId3v2Chapters({ tag: nestedTag(3), chapters });

it("matches the chapters the tag reads as", () => {
  expect(matches(CHAPTERS)).toBe(true);
});

it("compares the leaves of a chapter tree and drops fractional milliseconds", () => {
  const [first, second, third] = CHAPTERS as [ChapterInfo, ChapterInfo, ChapterInfo];
  const parent = { id: "p", startMs: 1000, endMs: 5000, subChapters: [second, third] };
  expect(matches([{ ...first, endMs: 1000.9 }, parent])).toBe(true);
});

it("matches an empty list for a missing tag or a tag without chapters", () => {
  expect(matchesId3v2Chapters({ tag: undefined, chapters: [] })).toBe(true);
  const empty = parseId3v2(writeId3v2({ majorVersion: 4, tag: { title: "T" } }));
  expect(matchesId3v2Chapters({ tag: empty, chapters: [] })).toBe(true);
});

it("does not match an empty list against chapters, nor chapters against none", () => {
  expect(matches([])).toBe(false);
  expect(matchesId3v2Chapters({ tag: undefined, chapters: CHAPTERS })).toBe(false);
});

it("does not match when a chapter is missing, added, reordered or changed", () => {
  const [first, second, third] = CHAPTERS as [ChapterInfo, ChapterInfo, ChapterInfo];
  const picture = { mimeType: "image/png", kind: 3, description: "", data: PNG_SIGNATURE } as const;
  expect(matches([first, second])).toBe(false);
  expect(matches([...CHAPTERS, { id: "x", startMs: 5000, endMs: 6000 }])).toBe(false);
  expect(matches([second, first, third])).toBe(false);
  expect(matches([{ ...first, id: "other" }, second, third])).toBe(false);
  expect(matches([{ ...first, startMs: 1 }, second, third])).toBe(false);
  expect(matches([{ ...first, endMs: 999 }, second, third])).toBe(false);
  expect(matches([{ ...first, title: "Other" }, second, third])).toBe(false);
  expect(matches([{ ...first, url: undefined }, second, third])).toBe(false);
  expect(matches([first, { ...second, picture: undefined }, third])).toBe(false);
  expect(matches([first, { ...second, picture }, third])).toBe(false);
  expect(matches([{ ...first, picture }, second, third])).toBe(false);
});

it("matches the chapters of a v2.4 tag", () => {
  expect(matchesId3v2Chapters({ tag: nestedTag(4), chapters: CHAPTERS })).toBe(true);
});

const FIXTURE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../tests/fixtures/mp3/v23-basic.mp3",
);

/** An MP3 whose tag is `tagBytes`, with the audio of the fixture. */
const mp3With = async (tagBytes: Uint8Array): Promise<Uint8Array> => {
  const source = new Uint8Array(await readFile(FIXTURE));
  const audio = source.subarray(findMp3AudioStart(source));
  const out = new Uint8Array(tagBytes.length + audio.length);
  out.set(tagBytes, 0);
  out.set(audio, tagBytes.length);
  return out;
};

/** The `CHAP` / `CTOC` frames of a file, in tag order. */
const chapterFrames = (bytes: Uint8Array): Id3v2Frame[] =>
  (parseId3v2(bytes)?.frames ?? []).filter((frame) => frame.id === "CHAP" || frame.id === "CTOC");

it("keeps a nested table of contents when a loaded track is saved with another title", async () => {
  const original = await mp3With(
    writeId3v2({ majorVersion: 3, tag: { title: "Before" }, preserveFrames: nestedFrames(3) }),
  );
  const before = await readMetadata(original);
  expect(before.chapters).toEqual(CHAPTERS);

  const updated = await writeMetadata(original, {
    tag: { title: "After" },
    chapters: before.chapters,
  });
  expect(chapterFrames(updated)).toEqual(chapterFrames(original));
  expect(chapterFrames(updated).filter((frame) => frame.id === "CTOC")).toHaveLength(2);
  const after = await readMetadata(updated);
  expect(after.tag.title).toBe("After");
  expect(after.chapters).toEqual(CHAPTERS);
});

it("replaces a nested table of contents with a flat one once a chapter changes", async () => {
  const original = await mp3With(
    writeId3v2({ majorVersion: 3, tag: {}, preserveFrames: nestedFrames(3) }),
  );
  const [first, ...rest] = CHAPTERS as [ChapterInfo, ...ChapterInfo[]];
  const edited = [{ ...first, title: "Edited" }, ...rest];
  const updated = await writeMetadata(original, { tag: {}, chapters: edited });
  expect(chapterFrames(updated).filter((frame) => frame.id === "CTOC")).toHaveLength(1);
  expect((await readMetadata(updated)).chapters).toEqual(edited);
});

/** A chapter whose title and picture are both sub-frames of 128 bytes or more. */
const LONG: ChapterInfo = {
  id: "long",
  startMs: 0,
  endMs: 1000,
  title: "t".repeat(300),
  picture: {
    mimeType: "image/png",
    kind: 0,
    description: "",
    data: new Uint8Array(400).fill(0x7f).map((byte, n) => (n < 8 ? (PNG_SIGNATURE[n] ?? 0) : byte)),
  },
};

/** {@link nestedFrames} with {@link LONG} in place of `ch1`, and a long description on the nested `CTOC`. */
const longNestedFrames = (majorVersion: 3 | 4): Id3v2Frame[] => [
  chapterToChap({ chapter: LONG, majorVersion }),
  ...CHAPTERS.slice(1).map((chapter) => chapterToChap({ chapter, majorVersion })),
  buildCtoc({
    id: "toc",
    childElementIds: ["long", "main"],
    isTopLevel: true,
    ordered: true,
    majorVersion,
  }),
  buildCtoc({
    id: "main",
    childElementIds: ["ch2", "ch3"],
    isTopLevel: false,
    ordered: true,
    description: "d".repeat(200),
    majorVersion,
  }),
];

it.each([
  { from: 4, to: 3, label: "handed back unchanged", handBack: true },
  { from: 4, to: 3, label: "omitted", handBack: false },
  { from: 3, to: 4, label: "handed back unchanged", handBack: true },
  { from: 3, to: 4, label: "omitted", handBack: false },
] as const)(
  "keeps the nested chapters of a v2.$from tag written as v2.$to when chapters are $label",
  async ({ from, to, handBack }) => {
    const original = await mp3With(
      writeId3v2({ majorVersion: from, tag: {}, preserveFrames: longNestedFrames(from) }),
    );
    const before = await readMetadata(original);
    expect(before.chapters).toEqual([LONG, ...CHAPTERS.slice(1)]);

    const updated = await writeMetadata(original, {
      tag: { title: "T" },
      ...(handBack ? { chapters: before.chapters } : {}),
      id3v2MajorVersion: to,
    } as WriteOptions);
    expect(parseId3v2(updated)?.majorVersion).toBe(to);
    // Frame for frame what the writer would emit for the target version.
    expect(chapterFrames(updated)).toEqual(longNestedFrames(to));
    expect((await readMetadata(updated)).chapters).toEqual(before.chapters);
  },
);

it("keeps more than 255 chapters written by another tool when the track is saved unchanged", async () => {
  const chapters: ChapterInfo[] = Array.from({ length: 300 }, (_unused, n) => ({
    id: `c${n}`,
    startMs: n * 1000,
    endMs: (n + 1) * 1000,
    title: `Chapter ${n}`,
  }));
  const original = await mp3With(
    writeId3v2({
      majorVersion: 3,
      tag: {},
      preserveFrames: chapters.map((chapter) => chapterToChap({ chapter, majorVersion: 3 })),
    }),
  );
  const before = await readMetadata(original);
  expect(before.chapters).toEqual(chapters);

  const updated = await writeMetadata(original, { tag: { title: "T" }, chapters: before.chapters });
  expect((await readMetadata(updated)).chapters).toEqual(chapters);
});

it.each([
  ["handed back unchanged", true],
  ["omitted", false],
])(
  "marks the byte offsets of kept CHAP frames as unused when chapters are %s",
  async (_label, handBack) => {
    const withOffsets = CHAPTERS.map((chapter) => {
      const frame = chapterToChap({ chapter, majorVersion: 3 });
      const data = frame.data.slice();
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      view.setUint32(chapter.id.length + 1 + 8, 4096);
      view.setUint32(chapter.id.length + 1 + 12, 8192);
      return { ...frame, data };
    });
    const original = await mp3With(
      writeId3v2({ majorVersion: 3, tag: {}, preserveFrames: withOffsets }),
    );
    const before = await readMetadata(original);
    expect(before.chapters).toEqual(CHAPTERS);

    const updated = await writeMetadata(original, {
      tag: { title: "A title that makes the tag longer and moves the audio" },
      ...(handBack ? { chapters: before.chapters } : {}),
    });
    expect(chapterFrames(updated)).toEqual(
      CHAPTERS.map((chapter) => chapterToChap({ chapter, majorVersion: 3 })),
    );
    expect((await readMetadata(updated)).chapters).toEqual(CHAPTERS);
  },
);
