import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { readMetadata, writeMetadata } from "../../mme.js";
import type { ChapterInfo } from "../../types.js";
import { parseFlac } from "./parseFlac/parseFlac.js";

const FIXTURES_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../tests/fixtures/flac",
);

const loadFixture = (name: string): Promise<Uint8Array> =>
  readFile(resolve(FIXTURES_DIR, name)).then(
    (b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength),
  );

it("round-trips updated tags through read → write → read", async () => {
  const original = await loadFixture("basic.flac");
  const updated = await writeMetadata(original, {
    tag: {
      title: "New Title",
      artist: "New Artist",
      album: "New Album",
      trackNumber: 5,
      trackTotal: 12,
      year: 2025,
    },
  });
  const result = await readMetadata(updated);
  expect(result.tag).toMatchObject({
    title: "New Title",
    artist: "New Artist",
    album: "New Album",
    trackNumber: 5,
    trackTotal: 12,
    year: 2025,
  });
});

it("keeps the audio offset stable when padding can absorb the new tag", async () => {
  const original = await loadFixture("basic.flac");
  const before = parseFlac(original);
  // Same-size tag: the padding budget should fully absorb the rewrite.
  const updated = await writeMetadata(original, {
    tag: { title: "FLAC basic", artist: "Tester" },
  });
  const after = parseFlac(updated);
  expect(after.audioOffset).toBe(before.audioOffset);
  // Audio bytes are also identical (the trailing payload is preserved verbatim).
  expect(updated.subarray(after.audioOffset)).toEqual(original.subarray(before.audioOffset));
});

it("expands the metadata region when the new tag is too large for the padding", async () => {
  // The "tight-padding" fixture is generated with a metadata region that
  // already had to grow on initial assembly, so any non-trivial edit forces
  // another grow. Verify the audio bytes are still preserved verbatim.
  const original = await loadFixture("tight-padding.flac");
  const before = parseFlac(original);
  const updated = await writeMetadata(original, {
    tag: {
      title: `Way longer title than fit before ${"x".repeat(200)}`,
      artist: `Long-named artist ${"y".repeat(200)}`,
    },
  });
  const after = parseFlac(updated);
  expect(after.audioOffset).toBeGreaterThanOrEqual(before.audioOffset);
  expect(updated.subarray(after.audioOffset)).toEqual(original.subarray(before.audioOffset));
});

it("preserves embedded pictures across a write", async () => {
  const original = await loadFixture("with-picture.flac");
  const updated = await writeMetadata(original, {
    tag: { title: "Updated Title" },
  });
  const result = await readMetadata(updated);
  expect(result.tag.title).toBe("Updated Title");
  expect(result.pictures).toHaveLength(1);
  expect(result.pictures[0]?.mimeType).toBe("image/png");
});

it("replaces pictures when the caller supplies an explicit list", async () => {
  const original = await loadFixture("with-picture.flac");
  const newPicture = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const updated = await writeMetadata(original, {
    tag: {},
    pictures: [{ mimeType: "image/jpeg", kind: 3, description: "New Cover", data: newPicture }],
  });
  const result = await readMetadata(updated);
  expect(result.pictures).toHaveLength(1);
  expect(result.pictures[0]?.mimeType).toBe("image/jpeg");
  expect(result.pictures[0]?.description).toBe("New Cover");
});

it("drops embedded pictures when the caller supplies an empty list", async () => {
  const original = await loadFixture("with-picture.flac");
  const updated = await writeMetadata(original, { tag: {}, pictures: [] });
  const result = await readMetadata(updated);
  expect(result.pictures).toEqual([]);
});

it("encodes lyrics via a Vorbis Comment LYRICS entry", async () => {
  const original = await loadFixture("basic.flac");
  const updated = await writeMetadata(original, {
    tag: {},
    lyrics: { synchronized: [{ timeMs: 1000, text: "Hello" }] },
  });
  const result = await readMetadata(updated);
  expect(result.lyrics?.synchronized).toEqual([{ timeMs: 1000, text: "Hello" }]);
});

it("preserves unmanaged Vorbis Comment entries (e.g. multi-value ARTIST)", async () => {
  const original = await loadFixture("with-picture.flac");
  // Round-trip without changing tag fields. The fixture includes two ARTIST
  // entries; the first wins as `tag.artist`, but the writer should still
  // re-emit any extras through `preserveEntries`.
  const updated = await writeMetadata(original, { tag: {} });
  const reparsed = parseFlac(updated);
  const artistEntries = reparsed.vorbisComment?.comments.filter((c) => c.key === "ARTIST") ?? [];
  expect(artistEntries.map((c) => c.value)).toEqual(["Tester", "Tester (alternate)"]);
});

it("removes a numeric field when it is set to null", async () => {
  const original = await loadFixture("basic.flac");
  const withBpm = await writeMetadata(original, { tag: { bpm: 128 } });
  expect((await readMetadata(withBpm)).tag.bpm).toBe(128);

  const cleared = await writeMetadata(withBpm, { tag: { bpm: null } });
  const result = await readMetadata(cleared);
  expect(result.tag.bpm).toBeUndefined();
  // Untouched fields survive the deletion.
  expect(result.tag.album).toBe("Phase3 Album");
});

it("preserves a numeric field left undefined", async () => {
  const original = await loadFixture("basic.flac");
  const withBpm = await writeMetadata(original, { tag: { bpm: 128 } });
  const rewritten = await writeMetadata(withBpm, { tag: { title: "Renamed", bpm: undefined } });
  const result = await readMetadata(rewritten);
  expect(result.tag.title).toBe("Renamed");
  expect(result.tag.bpm).toBe(128);
});

it("drops DATE when both year and recordingDate are cleared", async () => {
  const original = await loadFixture("basic.flac");
  const cleared = await writeMetadata(original, { tag: { year: null, recordingDate: null } });
  const result = await readMetadata(cleared);
  expect(result.tag.year).toBeUndefined();
  expect(result.tag.recordingDate).toBeUndefined();
});

it("falls back to year for DATE when only recordingDate is cleared", async () => {
  const original = await loadFixture("basic.flac");
  const rewritten = await writeMetadata(original, { tag: { recordingDate: "", year: 2020 } });
  const result = await readMetadata(rewritten);
  expect(result.tag.recordingDate).toBe("2020");
  expect(result.tag.year).toBe(2020);
});

it("round-trips rating through the RATING comment", async () => {
  const original = await loadFixture("basic.flac");
  const rewritten = await writeMetadata(original, { tag: { rating: 0.7 } });
  expect((await readMetadata(rewritten)).tag.rating).toBeCloseTo(0.7, 10);

  const cleared = await writeMetadata(rewritten, { tag: { rating: null } });
  expect((await readMetadata(cleared)).tag.rating).toBeUndefined();
});

/** List the Vorbis Comment entries of a FLAC file as `KEY=VALUE` lines. */
const commentLines = (bytes: Uint8Array): string[] =>
  (parseFlac(bytes).vorbisComment?.comments ?? []).map(({ key, value }) => `${key}=${value}`);

const NEW_CHAPTERS: readonly ChapterInfo[] = [
  { id: "x", startMs: 0, endMs: 1050, title: "Opening", url: "https://example.com/opening" },
  { id: "y", startMs: 1050, endMs: 90_000, title: "本編" },
  { id: "z", startMs: 90_000, endMs: 90_000 },
];

it("adds chapters to a file that has none and re-reads them", async () => {
  const updated = await writeMetadata(await loadFixture("basic.flac"), {
    tag: {},
    chapters: NEW_CHAPTERS,
  });
  expect(commentLines(updated).filter((line) => line.startsWith("CHAPTER"))).toEqual([
    "CHAPTER001=00:00:00.000",
    "CHAPTER001NAME=Opening",
    "CHAPTER001URL=https://example.com/opening",
    "CHAPTER002=00:00:01.050",
    "CHAPTER002NAME=本編",
    "CHAPTER003=00:01:30.000",
  ]);

  const reread = await readMetadata(updated);
  expect(reread.chapters).toEqual([
    { id: "001", startMs: 0, endMs: 1050, title: "Opening", url: "https://example.com/opening" },
    { id: "002", startMs: 1050, endMs: 90_000, title: "本編" },
    { id: "003", startMs: 90_000, endMs: 90_000 },
  ]);
  expect(reread.tag.title).toBe("FLAC basic");
});

it("replaces existing chapters without leaving old entries behind", async () => {
  const updated = await writeMetadata(await loadFixture("chapters.flac"), {
    tag: {},
    chapters: [{ id: "only", startMs: 5000, endMs: 6000, title: "Only" }],
  });
  expect(commentLines(updated)).toEqual([
    "TITLE=FLAC chapters",
    "ARTIST=Tester",
    "LYRICS=the quick brown fox jumps over the lazy dog",
    "CHAPTER001=00:00:05.000",
    "CHAPTER001NAME=Only",
  ]);
});

it("removes every chapter entry when given an empty list", async () => {
  const updated = await writeMetadata(await loadFixture("chapters-loose.flac"), {
    tag: {},
    chapters: [],
  });
  // `CHAPTERS` is not a chapter key and stays; so does the orphan-free rest.
  expect(commentLines(updated)).toEqual(["TITLE=FLAC loose chapters", "CHAPTERS=4"]);
  expect((await readMetadata(updated)).chapters).toEqual([]);
});

it.each(["chapters.flac", "chapters-loose.flac"])(
  "leaves the chapter entries of %s untouched when chapters are omitted",
  async (fixture) => {
    const original = await loadFixture(fixture);
    const updated = await writeMetadata(original, {
      tag: { title: "Retitled" },
      lyrics: { language: "eng", description: "", unsynchronized: "new lyrics" },
    });
    const chapterLines = (bytes: Uint8Array): string[] =>
      commentLines(bytes).filter((line) => /^chapter/i.test(line));
    expect(chapterLines(updated)).toEqual(chapterLines(original));
    expect((await readMetadata(updated)).chapters).toEqual((await readMetadata(original)).chapters);
    expect((await readMetadata(updated)).tag.title).toBe("Retitled");
  },
);

it("keeps pictures, lyrics and unknown entries when chapters are written", async () => {
  const withExtras = await writeMetadata(await loadFixture("with-picture.flac"), {
    tag: {},
    lyrics: { language: "eng", description: "", unsynchronized: "kept lyrics" },
  });
  const before = await readMetadata(withExtras);
  const updated = await writeMetadata(withExtras, { tag: {}, chapters: NEW_CHAPTERS });
  const after = await readMetadata(updated);
  expect(after.pictures).toEqual(before.pictures);
  expect(after.lyrics).toEqual(before.lyrics);
  expect(after.tag).toEqual(before.tag);
  // The multi-value ARTIST entry is not managed by the tag mapping.
  expect(commentLines(updated)).toContain("ARTIST=Tester (alternate)");
  expect(after.chapters).toHaveLength(3);
});

it.each(["chapters.flac", "chapters-loose.flac"])(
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
  },
);

it("renumbers loosely written chapters from 001 once one of them changes", async () => {
  const original = await readMetadata(await loadFixture("chapters-loose.flac"));
  const [first, ...rest] = original.chapters as [ChapterInfo, ...ChapterInfo[]];
  const edited = [{ ...first, title: "Edited" }, ...rest];
  const updated = await writeMetadata(await loadFixture("chapters-loose.flac"), {
    tag: {},
    chapters: edited,
  });
  const reread = await readMetadata(updated);
  const withoutId = (chapters: readonly ChapterInfo[]): Omit<ChapterInfo, "id">[] =>
    chapters.map(({ id: _id, ...others }) => others);
  expect(withoutId(reread.chapters)).toEqual(withoutId(edited));
  expect(reread.chapters.map((chapter) => chapter.id)).toEqual(["001", "002", "003"]);
  // The entry with an unreadable time was a chapter key, so the rewrite drops it.
  expect(reread.warnings).toBeUndefined();
});

it("writes at most 999 chapters", async () => {
  const chapters: ChapterInfo[] = Array.from({ length: 1000 }, (_unused, n) => ({
    id: `c${n}`,
    startMs: n * 1000,
    endMs: (n + 1) * 1000,
  }));
  const updated = await writeMetadata(await loadFixture("basic.flac"), { tag: {}, chapters });
  const reread = await readMetadata(updated);
  expect(reread.chapters).toHaveLength(999);
  expect(reread.chapters.at(-1)).toMatchObject({ id: "999", startMs: 998_000 });
});
