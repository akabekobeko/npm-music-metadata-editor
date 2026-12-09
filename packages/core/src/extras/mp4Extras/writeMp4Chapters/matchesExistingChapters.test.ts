import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import { readMp4 } from "../../../formats/mp4/readMp4/readMp4.js";
import { writeMp4 } from "../../../formats/mp4/writeMp4/writeMp4.js";
import type { ChapterInfo } from "../../../types.js";
import { matchesExistingChapters } from "./matchesExistingChapters.js";

const FIXTURE_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../tests/fixtures/mp4",
);

/** Load a fixture, what it reads as, and a matcher bound to it. */
const load = async (name: string) => {
  const source = new Uint8Array(await readFile(resolve(FIXTURE_DIR, name)));
  const tree = parseAtomTree(source);
  const { chapters } = await readMp4(source);
  return {
    chapters,
    matches: (candidate: readonly ChapterInfo[]): boolean =>
      matchesExistingChapters({ source, tree, chapters: candidate }),
  };
};

it.each([
  "chapters-nero-v0.mp4",
  "chapters-nero-v1.m4a",
  "chapters-quicktime.m4a",
  "chapters-quicktime-pictures.m4a",
  "chapters-both.m4b",
  "chapters-both-mismatch.m4a",
])("matches the chapters %s reads as", async (name) => {
  const { chapters, matches } = await load(name);
  expect(chapters.length).toBeGreaterThan(0);
  expect(matches(chapters)).toBe(true);
});

it("matches an empty list for a file without chapters or with unreadable ones", async () => {
  expect((await load("basic.m4a")).matches([])).toBe(true);
  expect((await load("chapters-quicktime-broken.m4a")).matches([])).toBe(true);
});

it("does not match an empty list for a file with chapters, nor chapters for a file without", async () => {
  const { chapters, matches } = await load("chapters-quicktime.m4a");
  expect(matches([])).toBe(false);
  expect((await load("basic.m4a")).matches(chapters)).toBe(false);
});

it("does not match when a chapter is missing, added or changed", async () => {
  const { chapters, matches } = await load("chapters-quicktime.m4a");
  const [first, second, third] = chapters as [ChapterInfo, ChapterInfo, ChapterInfo];
  expect(matches([first, second])).toBe(false);
  expect(matches([...chapters, { id: "x", startMs: 170_000, endMs: 180_000 }])).toBe(false);
  expect(matches([first, { ...second, title: "Other" }, third])).toBe(false);
  expect(matches([first, { ...second, startMs: second.startMs + 1 }, third])).toBe(false);
  expect(matches([first, second, { ...third, endMs: third.endMs - 1 }])).toBe(false);
});

it("ignores what MP4 does not store: id, url, order of the list and the hierarchy", async () => {
  const { chapters, matches } = await load("chapters-quicktime.m4a");
  const [first, second, third] = chapters as [ChapterInfo, ChapterInfo, ChapterInfo];
  expect(matches([third, { ...first, id: "other", url: "https://example.com/" }, second])).toBe(
    true,
  );
  expect(
    matches([{ id: "part", startMs: 0, endMs: 180_000, title: "Part", subChapters: chapters }]),
  ).toBe(true);
});

it("treats a missing title like an empty one", async () => {
  const source = new Uint8Array(await readFile(resolve(FIXTURE_DIR, "basic.m4a")));
  const written = await writeMp4(source, {
    tag: {},
    chapters: [
      { id: "a", startMs: 0, endMs: 1_000 },
      { id: "b", startMs: 1_000, endMs: 2_000, title: "Named" },
    ],
  });
  const { chapters } = await readMp4(written);
  expect(chapters[0]).toEqual({ id: "chp1", startMs: 0, endMs: 1_000 });

  const tree = parseAtomTree(written);
  const withEmptyTitle = [{ ...(chapters[0] as ChapterInfo), title: "" }, ...chapters.slice(1)];
  expect(matchesExistingChapters({ source: written, tree, chapters: chapters })).toBe(true);
  expect(matchesExistingChapters({ source: written, tree, chapters: withEmptyTitle })).toBe(true);
});
