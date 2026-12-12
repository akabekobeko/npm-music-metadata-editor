import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { readMetadata, writeMetadata } from "../../../mme.js";
import type { ChapterInfo, PictureInfo } from "../../../types.js";
import { OGG_CRC_OFFSET } from "../constants.js";
import { crc32Ogg } from "../page/crc32.js";
import { parseOggPages } from "../page/parseOggPages.js";
import { parseOggHeaders } from "../readOgg/parseOggHeaders.js";

const FIXTURES_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../tests/fixtures/ogg",
);

const loadFixture = (name: string): Promise<Uint8Array> =>
  readFile(resolve(FIXTURES_DIR, name)).then(
    (b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength),
  );

/**
 * Re-compute every page's CRC and report whether the embedded value matches.
 *
 * Used by tests to ensure the writer produces a byte-stream that any
 * compliant Ogg reader (libvorbisedit, ffmpeg, ...) would accept.
 */
const allCrcsValid = (bytes: Uint8Array): boolean => {
  for (const page of parseOggPages(bytes)) {
    const slice = bytes.slice(page.pageStart, page.pageStart + page.pageSize);
    slice[OGG_CRC_OFFSET] = 0;
    slice[OGG_CRC_OFFSET + 1] = 0;
    slice[OGG_CRC_OFFSET + 2] = 0;
    slice[OGG_CRC_OFFSET + 3] = 0;
    if (crc32Ogg(slice) !== page.crcChecksum) {
      return false;
    }
  }

  return true;
};

it("round-trips updated Vorbis tags through read → write → read", async () => {
  const original = await loadFixture("vorbis-basic.ogg");
  const updated = await writeMetadata(original, {
    tag: {
      title: "Updated Vorbis",
      artist: "New Artist",
      album: "New Album",
      trackNumber: 5,
      trackTotal: 12,
      year: 2025,
    },
  });
  expect(allCrcsValid(updated)).toBe(true);

  const result = await readMetadata(updated);
  expect(result.audioFormat).toBe("ogg");
  expect(result.tag).toMatchObject({
    title: "Updated Vorbis",
    artist: "New Artist",
    album: "New Album",
    trackNumber: 5,
    trackTotal: 12,
    year: 2025,
  });
});

it("round-trips Opus tags and preserves audioFormat='opus'", async () => {
  const original = await loadFixture("opus-basic.opus");
  const updated = await writeMetadata(original, {
    tag: { title: "Updated Opus", trackNumber: 2 },
  });
  expect(allCrcsValid(updated)).toBe(true);

  const result = await readMetadata(updated);
  expect(result.audioFormat).toBe("opus");
  expect(result.tag.title).toBe("Updated Opus");
  expect(result.tag.trackNumber).toBe(2);
  // Untouched fields survive the rewrite.
  expect(result.tag.artist).toBe("Tester");
  expect(result.tag.album).toBe("Phase5 Album");
});

it("renumbers trailing pages so sequence numbers stay contiguous", async () => {
  const original = await loadFixture("vorbis-multipage.ogg");
  const updated = await writeMetadata(original, {
    tag: { title: "tiny" },
  });
  expect(allCrcsValid(updated)).toBe(true);

  const sequences = Array.from(parseOggPages(updated)).map((page) => page.pageSequence);
  expect(sequences[0]).toBe(0);
  // Every subsequent page increments the sequence by exactly 1.
  for (let i = 1; i < sequences.length; i++) {
    expect(sequences[i]).toBe((sequences[i - 1] ?? 0) + 1);
  }
});

it("re-pages the comment block when growth forces multiple header pages", async () => {
  // Force a tag so large the comment packet exceeds 255 segments * 255 bytes
  // = 65 025 bytes, which is the per-page limit. The writer must split into
  // multiple header pages with the continuation flag set on subsequent ones.
  const original = await loadFixture("vorbis-basic.ogg");
  const updated = await writeMetadata(original, {
    tag: { description: "x".repeat(70_000) },
  });
  expect(allCrcsValid(updated)).toBe(true);

  const result = await readMetadata(updated);
  expect(result.tag.description?.length).toBe(70_000);
});

it("preserves untouched tag entries via preserveEntries", async () => {
  const original = await loadFixture("vorbis-basic.ogg");
  const updated = await writeMetadata(original, {
    tag: { title: "renamed" },
  });
  const result = await readMetadata(updated);
  expect(result.tag.title).toBe("renamed");
  // Fields the caller did not touch survive the rewrite.
  expect(result.tag.artist).toBe("Tester");
  expect(result.tag.album).toBe("Phase5 Album");
  expect(result.tag.trackNumber).toBe(3);
});

it("removes a numeric field when it is set to null (Vorbis)", async () => {
  const original = await loadFixture("vorbis-basic.ogg");
  const withBpm = await writeMetadata(original, { tag: { bpm: 140 } });
  expect((await readMetadata(withBpm)).tag.bpm).toBe(140);

  const cleared = await writeMetadata(withBpm, { tag: { bpm: null, trackTotal: null } });
  const result = await readMetadata(cleared);
  expect(result.tag.bpm).toBeUndefined();
  expect(result.tag.trackTotal).toBeUndefined();
  expect(result.tag.trackNumber).toBe(3);
  expect(allCrcsValid(cleared)).toBe(true);
});

it("removes a numeric field when it is set to null (Opus)", async () => {
  const original = await loadFixture("opus-basic.opus");
  const cleared = await writeMetadata(original, { tag: { trackNumber: null } });
  const result = await readMetadata(cleared);
  expect(result.tag.trackNumber).toBeUndefined();
  expect(result.tag.title).toBe("Opus basic");
});

it.each(["vorbis-basic.ogg", "opus-basic.opus"])(
  "round-trips rating through the RATING comment (%s)",
  async (name) => {
    const original = await loadFixture(name);
    const rewritten = await writeMetadata(original, { tag: { rating: 0.5 } });
    expect((await readMetadata(rewritten)).tag.rating).toBeCloseTo(0.5, 10);
    expect(allCrcsValid(rewritten)).toBe(true);
  },
);

/** List the Vorbis Comment entries of an Ogg file as `KEY=VALUE` lines. */
const commentLines = (bytes: Uint8Array): string[] =>
  parseOggHeaders(bytes).vorbisComment.comments.map(({ key, value }) => `${key}=${value}`);

const NEW_CHAPTERS: readonly ChapterInfo[] = [
  { id: "x", startMs: 0, endMs: 1050, title: "Opening", url: "https://example.com/opening" },
  { id: "y", startMs: 1050, endMs: 90_000, title: "本編" },
  { id: "z", startMs: 90_000, endMs: 90_000 },
];

it.each([
  ["vorbis-basic.ogg", "ogg"],
  ["opus-basic.opus", "opus"],
])("adds chapters to %s and re-reads them", async (fixture, audioFormat) => {
  const original = await loadFixture(fixture);
  const updated = await writeMetadata(original, { tag: {}, chapters: NEW_CHAPTERS });
  expect(allCrcsValid(updated)).toBe(true);
  expect(commentLines(updated).filter((line) => line.startsWith("CHAPTER"))).toEqual([
    "CHAPTER001=00:00:00.000",
    "CHAPTER001NAME=Opening",
    "CHAPTER001URL=https://example.com/opening",
    "CHAPTER002=00:00:01.050",
    "CHAPTER002NAME=本編",
    "CHAPTER003=00:01:30.000",
  ]);

  const reread = await readMetadata(updated);
  expect(reread.audioFormat).toBe(audioFormat);
  expect(reread.chapters).toEqual([
    { id: "001", startMs: 0, endMs: 1050, title: "Opening", url: "https://example.com/opening" },
    { id: "002", startMs: 1050, endMs: 90_000, title: "本編" },
    { id: "003", startMs: 90_000, endMs: 90_000 },
  ]);
  expect(reread.tag).toEqual((await readMetadata(original)).tag);
});

it.each([
  ["vorbis-chapters.ogg", "OGG Vorbis chapters"],
  ["opus-chapters.opus", "Opus chapters"],
])("replaces the chapters of %s without leaving old entries behind", async (fixture, title) => {
  const updated = await writeMetadata(await loadFixture(fixture), {
    tag: {},
    chapters: [{ id: "only", startMs: 5000, endMs: 6000, title: "Only" }],
  });
  expect(allCrcsValid(updated)).toBe(true);
  expect(commentLines(updated)).toEqual([
    `TITLE=${title}`,
    "ARTIST=Tester",
    "LYRICS=the quick brown fox jumps over the lazy dog",
    "CHAPTER001=00:00:05.000",
    "CHAPTER001NAME=Only",
  ]);
});

it.each(["vorbis-chapters-loose.ogg", "opus-chapters.opus"])(
  "removes every chapter entry of %s when given an empty list",
  async (fixture) => {
    const updated = await writeMetadata(await loadFixture(fixture), { tag: {}, chapters: [] });
    expect(commentLines(updated).filter((line) => /^chapter\d/i.test(line))).toEqual([]);
    expect((await readMetadata(updated)).chapters).toEqual([]);
  },
);

it("keeps the non-chapter CHAPTERS entry when chapters are cleared", async () => {
  const updated = await writeMetadata(await loadFixture("vorbis-chapters-loose.ogg"), {
    tag: {},
    chapters: [],
  });
  expect(commentLines(updated)).toEqual(["TITLE=OGG Vorbis loose chapters", "CHAPTERS=4"]);
});

it.each(["vorbis-chapters.ogg", "vorbis-chapters-loose.ogg", "opus-chapters.opus"])(
  "leaves the chapter entries of %s untouched when chapters are omitted",
  async (fixture) => {
    const original = await loadFixture(fixture);
    const updated = await writeMetadata(original, {
      tag: { title: "Retitled" },
      pictures: [],
      lyrics: { language: "eng", description: "", unsynchronized: "new lyrics" },
    });
    const chapterLines = (bytes: Uint8Array): string[] =>
      commentLines(bytes).filter((line) => /^chapter/i.test(line));
    expect(chapterLines(updated)).toEqual(chapterLines(original));
    expect((await readMetadata(updated)).chapters).toEqual((await readMetadata(original)).chapters);
    expect((await readMetadata(updated)).tag.title).toBe("Retitled");
  },
);

it.each(["vorbis-basic.ogg", "opus-basic.opus"])(
  "keeps pictures, lyrics and unknown entries of %s when chapters are written",
  async (fixture) => {
    const picture: PictureInfo = {
      mimeType: "image/png",
      kind: 3,
      description: "",
      data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    };
    const withExtras = await writeMetadata(await loadFixture(fixture), {
      tag: {},
      pictures: [picture],
      lyrics: { language: "eng", description: "", unsynchronized: "kept lyrics" },
    });
    const before = await readMetadata(withExtras);
    const updated = await writeMetadata(withExtras, { tag: {}, chapters: NEW_CHAPTERS });
    const after = await readMetadata(updated);
    expect(after.pictures).toEqual(before.pictures);
    expect(after.pictures).toHaveLength(1);
    expect(after.lyrics).toEqual(before.lyrics);
    expect(after.tag).toEqual(before.tag);
    expect(after.chapters).toHaveLength(3);
  },
);

it.each(["vorbis-chapters.ogg", "vorbis-chapters-loose.ogg", "opus-chapters.opus"])(
  "leaves the chapter entries of %s untouched when handed the chapters it reads as",
  async (fixture) => {
    const original = await loadFixture(fixture);
    const before = await readMetadata(original);
    const updated = await writeMetadata(original, {
      tag: { title: "Retitled" },
      chapters: before.chapters,
    });
    const chapterLines = (bytes: Uint8Array): string[] =>
      commentLines(bytes).filter((line) => /^chapter/i.test(line));
    expect(chapterLines(updated)).toEqual(chapterLines(original));
    const after = await readMetadata(updated);
    expect(after.chapters).toEqual(before.chapters);
    expect(after.warnings).toEqual(before.warnings);
    expect(after.tag.title).toBe("Retitled");
    expect(allCrcsValid(updated)).toBe(true);
  },
);

it("renumbers loosely written chapters from 001 once one of them changes", async () => {
  const bytes = await loadFixture("vorbis-chapters-loose.ogg");
  const original = await readMetadata(bytes);
  const [first, ...rest] = original.chapters as [ChapterInfo, ...ChapterInfo[]];
  const edited = [{ ...first, title: "Edited" }, ...rest];
  const updated = await writeMetadata(bytes, { tag: {}, chapters: edited });
  const reread = await readMetadata(updated);
  const withoutId = (chapters: readonly ChapterInfo[]): Omit<ChapterInfo, "id">[] =>
    chapters.map(({ id: _id, ...others }) => others);
  expect(withoutId(reread.chapters)).toEqual(withoutId(edited));
  expect(reread.chapters.map((chapter) => chapter.id)).toEqual(["001", "002", "003"]);
  // The entry with an unreadable time was a chapter key, so the rewrite drops it.
  expect(reread.warnings).toBeUndefined();
});

it("writes at most 999 chapters, spanning several header pages", async () => {
  const chapters: ChapterInfo[] = Array.from({ length: 1000 }, (_unused, n) => ({
    id: `c${n}`,
    startMs: n * 1000,
    endMs: (n + 1) * 1000,
    title: `Chapter ${n}`,
  }));
  const updated = await writeMetadata(await loadFixture("opus-basic.opus"), { tag: {}, chapters });
  expect(allCrcsValid(updated)).toBe(true);
  const reread = await readMetadata(updated);
  expect(reread.chapters).toHaveLength(999);
  expect(reread.chapters.at(-1)).toMatchObject({
    id: "999",
    startMs: 998_000,
    title: "Chapter 998",
  });
});
