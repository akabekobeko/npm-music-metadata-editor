import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
// Importing mme registers the ID3v2-backed formats (MP3 / WAV / AIFF) as a side effect.
import { readMetadata, writeMetadata } from "../../mme.js";
import type { ChapterInfo } from "../../types.js";

const FIXTURES_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../tests/fixtures");

const loadFixture = (name: string): Promise<Uint8Array> =>
  readFile(resolve(FIXTURES_DIR, name)).then(
    (b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength),
  );

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Covers every `ChapterInfo` field: url, picture, a gap, a hierarchy and a zero-length chapter. */
const CHAPTERS: readonly ChapterInfo[] = [
  { id: "ch1", startMs: 0, endMs: 1000, title: "Intro", url: "https://example.com/intro" },
  {
    id: "ch2",
    startMs: 1500,
    endMs: 5000,
    title: "本編",
    picture: { mimeType: "image/png", kind: 0, description: "", data: PNG_SIGNATURE },
    subChapters: [
      { id: "ch2-1", startMs: 1500, endMs: 3000, title: "Part 1" },
      { id: "ch2-2", startMs: 3000, endMs: 5000, title: "Part 2" },
    ],
  },
  { id: "ch3", startMs: 5000, endMs: 5000 },
];

/** What v1.2 reads back: the tree comes back flat, with parents kept next to their children. */
const REREAD_CHAPTERS: readonly ChapterInfo[] = [
  { id: "ch1", startMs: 0, endMs: 1000, title: "Intro", url: "https://example.com/intro" },
  {
    id: "ch2",
    startMs: 1500,
    endMs: 5000,
    title: "本編",
    picture: { mimeType: "image/png", kind: 0, description: "", data: PNG_SIGNATURE },
  },
  { id: "ch2-1", startMs: 1500, endMs: 3000, title: "Part 1" },
  { id: "ch2-2", startMs: 3000, endMs: 5000, title: "Part 2" },
  { id: "ch3", startMs: 5000, endMs: 5000 },
];

// The digests were taken from the output of v1.2.0. ID3v2 chapter handling is
// frozen for v1.3, so a mismatch means the CHAP / CTOC bytes changed by accident.
it.each([
  ["mp3/v24-with-extras.mp3", "8e4c428b3e3c6176e9f3e8424ee383d7e410595ad1e21c366c821cb134f4c563"],
  ["mp3/v23-basic.mp3", "3ab17512f947aa21d6057b865beb5484bee14182b4a083dcce3beca255b00193"],
  ["wav/id3.wav", "99902266baadf5e8d2f66fcebf1afba0afe2a991e44b31bce0b9467e7ee40a05"],
  ["aiff/id3.aiff", "c844d000d57cffb3793e4339406342819e8eb9c0d7c4247a9b5f2c979a0df306"],
])("writes and re-reads chapters in %s exactly as v1.2 did", async (fixture, digest) => {
  const written = await writeMetadata(await loadFixture(fixture), { tag: {}, chapters: CHAPTERS });
  expect(sha256(written)).toBe(digest);

  const reread = await readMetadata(written);
  expect(reread.chapters).toEqual(REREAD_CHAPTERS);

  // Writing the re-read chapters back is a fixed point.
  const rewritten = await writeMetadata(written, { tag: {}, chapters: reread.chapters });
  expect(sha256(rewritten)).toBe(digest);
});
