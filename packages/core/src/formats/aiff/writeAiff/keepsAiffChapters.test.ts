import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { readMetadata, writeMetadata } from "../../../mme.js";
import type { ChapterInfo } from "../../../types.js";
import { keepsAiffChapters } from "./keepsAiffChapters.js";

const loadFixture = async (name: string): Promise<Uint8Array> =>
  new Uint8Array(
    await readFile(resolve(import.meta.dirname, "../../../../tests/fixtures/aiff", name)),
  );

const CHAPTERS: readonly ChapterInfo[] = [
  { id: "ch0", startMs: 0, endMs: 1000, title: "Intro" },
  { id: "ch1", startMs: 1000, endMs: 2000 },
];

it("returns true for the chapters the ID3 chunk already reads as", async () => {
  const bytes = await writeMetadata(await loadFixture("id3.aiff"), { tag: {}, chapters: CHAPTERS });
  const { chapters } = await readMetadata(bytes);
  expect(keepsAiffChapters(bytes, chapters)).toBe(true);
});

it("returns false once a chapter differs", async () => {
  const bytes = await writeMetadata(await loadFixture("id3.aiff"), { tag: {}, chapters: CHAPTERS });
  expect(keepsAiffChapters(bytes, [{ id: "ch0", startMs: 0, endMs: 999, title: "Intro" }])).toBe(
    false,
  );
});

it("treats a file without an ID3 chunk as having no chapters", async () => {
  const bytes = await loadFixture("native.aiff");
  expect(keepsAiffChapters(bytes, [])).toBe(true);
  expect(keepsAiffChapters(bytes, CHAPTERS)).toBe(false);
});

it("returns false for bytes that are not FORM/AIFF", () => {
  expect(keepsAiffChapters(new Uint8Array(16), [])).toBe(false);
});
