import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { readMp4 } from "./readMp4.js";

const FIXTURE_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../tests/fixtures/mp4",
);

const loadFixture = async (name: string): Promise<Uint8Array> =>
  new Uint8Array(await readFile(resolve(FIXTURE_DIR, name)));

it("decodes the iTunes ilst from a basic M4A fixture", async () => {
  const bytes = await loadFixture("basic.m4a");
  const result = await readMp4(bytes);

  expect(result.audioFormat).toBe("m4a");
  expect(result.tag.title).toBe("MP4 basic");
  expect(result.tag.artist).toBe("Tester");
  expect(result.tag.album).toBe("Phase4 Album");
  expect(result.tag.trackNumber).toBe(2);
  expect(result.tag.trackTotal).toBe(10);
  expect(result.tag.year).toBe(2026);
  expect(result.pictures).toEqual([]);
});

it("decodes embedded covr picture data", async () => {
  const bytes = await loadFixture("with-picture.m4a");
  const result = await readMp4(bytes);

  expect(result.tag.title).toBe("MP4 with picture");
  expect(result.pictures).toHaveLength(1);
  expect(result.pictures[0]?.mimeType).toBe("image/png");
});

/** Chapters every chapter fixture carries, as read from the QuickTime form. */
const FIXTURE_CHAPTERS = [
  { id: "chp1", startMs: 0, endMs: 15_000, title: "Intro" },
  { id: "chp2", startMs: 15_000, endMs: 111_500, title: "Creating a new production" },
  { id: "chp3", startMs: 111_500, endMs: 180_000, title: "終章 Outro" },
];

it("returns no chapters and no warnings for a file without chapters", async () => {
  const result = await readMp4(await loadFixture("basic.m4a"));
  expect(result.chapters).toEqual([]);
  expect(result.warnings).toBeUndefined();
});

it("reads Nero chapters (chpl version 0), ending the last one at the movie duration", async () => {
  const result = await readMp4(await loadFixture("chapters-nero-v0.mp4"));
  expect(result.audioFormat).toBe("mp4");
  expect(result.durationMs).toBe(180_000);
  expect(result.chapters).toEqual(FIXTURE_CHAPTERS);
  expect(result.warnings).toBeUndefined();
  expect(result.tag.title).toBe("Nero v0");
});

it("reads Nero chapters (chpl version 1), keeping a first chapter that starts late", async () => {
  const result = await readMp4(await loadFixture("chapters-nero-v1.m4a"));
  expect(result.chapters).toEqual([
    { id: "chp1", startMs: 1_050, endMs: 15_000, title: "Late start" },
    ...FIXTURE_CHAPTERS.slice(1),
  ]);
  expect(result.warnings).toBeUndefined();
});

it.each([
  ["stco, encd after each title", "chapters-quicktime.m4a"],
  ["co64, no encd", "chapters-quicktime-co64.m4a"],
  ["moov after mdat, text track first", "chapters-quicktime-moov-last.m4a"],
])("reads QuickTime chapters (%s)", async (_, filename) => {
  const result = await readMp4(await loadFixture(filename));
  expect(result.audioFormat).toBe("m4a");
  expect(result.chapters).toEqual(FIXTURE_CHAPTERS);
  expect(result.warnings).toBeUndefined();
});

it("reads an M4B that carries both forms without a warning", async () => {
  const result = await readMp4(await loadFixture("chapters-both.m4b"));
  expect(result.audioFormat).toBe("m4a");
  expect(result.chapters).toEqual(FIXTURE_CHAPTERS);
  expect(result.warnings).toBeUndefined();
});

it("prefers Nero when it has more chapters than QuickTime, and says so", async () => {
  const result = await readMp4(await loadFixture("chapters-both-mismatch.m4a"));
  expect(result.chapters).toEqual([
    ...FIXTURE_CHAPTERS.slice(0, 2),
    { id: "chp3", startMs: 111_500, endMs: 150_000, title: "終章 Outro" },
    { id: "chp4", startMs: 150_000, endMs: 180_000, title: "Bonus" },
  ]);
  expect(result.warnings).toEqual([
    {
      severity: "warn",
      code: "mp4-chapter-mismatch",
      message: "Nero and QuickTime chapters disagree (Nero has 4, QuickTime has 3); using Nero",
    },
  ]);
});

it("flags a chapter picture track while still reading the titles", async () => {
  const result = await readMp4(await loadFixture("chapters-quicktime-pictures.m4a"));
  expect(result.chapters).toEqual(FIXTURE_CHAPTERS);
  expect(result.pictures).toEqual([]);
  expect(result.warnings).toEqual([
    {
      severity: "info",
      code: "mp4-chapter-pictures",
      message: "chapter pictures (track 3) are not read; rewriting the chapters discards them",
    },
  ]);
});

it("reads the tags and warns when the chapter sample table is broken", async () => {
  const result = await readMp4(await loadFixture("chapters-quicktime-broken.m4a"));
  expect(result.tag.title).toBe("QuickTime broken");
  expect(result.chapters).toEqual([]);
  expect(result.warnings).toEqual([
    {
      severity: "warn",
      code: "mp4-chapter-malformed",
      message: "QuickTime chapters (text track): skipped, stts declares more entries than it holds",
    },
  ]);
});
