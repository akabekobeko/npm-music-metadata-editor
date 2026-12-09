import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
// Importing mme registers the Ogg formats as a side effect.
import { readMetadata } from "../../../mme.js";

const FIXTURES_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../tests/fixtures/ogg",
);

const loadFixture = (name: string): Promise<Uint8Array> =>
  readFile(resolve(FIXTURES_DIR, name)).then(
    (b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength),
  );

it("reads the Vorbis fixture and projects fields onto TagData", async () => {
  const bytes = await loadFixture("vorbis-basic.ogg");
  const result = await readMetadata(bytes);
  expect(result.audioFormat).toBe("ogg");
  expect(result.tag).toMatchObject({
    title: "OGG Vorbis basic",
    artist: "Tester",
    album: "Phase5 Album",
    trackNumber: 3,
    trackTotal: 9,
    recordingDate: "2024-05-01",
    year: 2024,
  });
  expect(result.pictures).toEqual([]);
});

it("reads the Opus fixture as audioFormat='opus'", async () => {
  const bytes = await loadFixture("opus-basic.opus");
  const result = await readMetadata(bytes);
  expect(result.audioFormat).toBe("opus");
  expect(result.tag).toMatchObject({
    title: "Opus basic",
    artist: "Tester",
    album: "Phase5 Album",
    trackNumber: 1,
  });
});

it("reads the multi-tag Vorbis fixture without losing the long DESCRIPTION", async () => {
  const bytes = await loadFixture("vorbis-multipage.ogg");
  const result = await readMetadata(bytes);
  expect(result.tag.title).toBe("OGG Vorbis multipage");
  expect(result.tag.description?.length).toBe(600);
});

it.each([
  ["vorbis-chapters.ogg", "ogg"],
  ["opus-chapters.opus", "opus"],
])("reads CHAPTERxxx entries of %s as chapters", async (fixture, audioFormat) => {
  const result = await readMetadata(await loadFixture(fixture));
  expect(result.audioFormat).toBe(audioFormat);
  expect(result.chapters).toEqual([
    { id: "001", startMs: 0, endMs: 15_000, title: "Intro", url: "https://example.com/intro" },
    { id: "002", startMs: 15_000, endMs: 111_500, title: "Creating a new production" },
    // The dummy audio is shorter than the last start time, so the chapter ends where it starts.
    { id: "003", startMs: 111_500, endMs: 111_500, title: "Outro" },
  ]);
  expect(result.warnings).toBeUndefined();
  expect(result.lyrics?.unsynchronized).toBe("the quick brown fox jumps over the lazy dog");
});

it("reads loosely written chapters and warns about the unreadable one", async () => {
  const result = await readMetadata(await loadFixture("vorbis-chapters-loose.ogg"));
  expect(result.chapters).toEqual([
    { id: "02", startMs: 250, endMs: 300_500, title: "First" },
    {
      id: "1",
      startMs: 300_500,
      endMs: 600_000,
      title: "Second",
      url: "https://example.com/second",
    },
    { id: "000", startMs: 600_000, endMs: 600_000, title: "Last by time" },
  ]);
  expect(result.warnings).toEqual([
    {
      severity: "warn",
      code: "vorbis-comment-bad-chapter-time",
      message: 'CHAPTER004: skipped, cannot parse start time "not a time"',
    },
  ]);
});

it("returns no chapters and no warnings for a file without chapter keys", async () => {
  const result = await readMetadata(await loadFixture("vorbis-basic.ogg"));
  expect(result.chapters).toEqual([]);
  expect(result.warnings).toBeUndefined();
});
