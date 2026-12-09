import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
// Importing mme registers the FLAC format as a side effect.
import { readMetadata } from "../../../mme.js";

const FIXTURES_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../tests/fixtures/flac",
);

const loadFixture = (name: string): Promise<Uint8Array> =>
  readFile(resolve(FIXTURES_DIR, name)).then(
    (b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength),
  );

it("reads the basic FLAC fixture", async () => {
  const bytes = await loadFixture("basic.flac");
  const result = await readMetadata(bytes);
  expect(result.audioFormat).toBe("flac");
  expect(result.tag).toMatchObject({
    title: "FLAC basic",
    artist: "Tester",
    album: "Phase3 Album",
    trackNumber: 2,
    trackTotal: 10,
    recordingDate: "2024-04-01",
    year: 2024,
  });
  expect(result.pictures).toEqual([]);
});

it("reads embedded pictures and keeps the first multi-value entry", async () => {
  const bytes = await loadFixture("with-picture.flac");
  const result = await readMetadata(bytes);
  expect(result.tag).toMatchObject({
    title: "FLAC with picture",
    artist: "Tester",
    album: "Phase3 Album",
  });
  expect(result.pictures).toHaveLength(1);
  const picture = result.pictures[0];
  expect(picture?.mimeType).toBe("image/png");
  expect(picture?.kind).toBe(3);
  expect(picture?.data.length ?? 0).toBeGreaterThan(0);
});

it("reads CHAPTERxxx entries as chapters", async () => {
  const result = await readMetadata(await loadFixture("chapters.flac"));
  expect(result.chapters).toEqual([
    { id: "001", startMs: 0, endMs: 15_000, title: "Intro", url: "https://example.com/intro" },
    { id: "002", startMs: 15_000, endMs: 111_500, title: "Creating a new production" },
    // The fixture has no audio duration, so the last chapter ends where it starts.
    { id: "003", startMs: 111_500, endMs: 111_500, title: "Outro" },
  ]);
  expect(result.warnings).toBeUndefined();
  expect(result.tag.title).toBe("FLAC chapters");
  expect(result.lyrics?.unsynchronized).toBe("the quick brown fox jumps over the lazy dog");
});

it("reads loosely written chapters and warns about the unreadable one", async () => {
  const result = await readMetadata(await loadFixture("chapters-loose.flac"));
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
  const result = await readMetadata(await loadFixture("basic.flac"));
  expect(result.chapters).toEqual([]);
  expect(result.warnings).toBeUndefined();
});
