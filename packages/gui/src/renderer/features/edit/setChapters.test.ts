import type { ChapterInfo, Track } from "@mme/ipc";
import { expect, it } from "vitest";
import type { TrackRow } from "../tracks/types.js";
import { setChapters } from "./setChapters.js";

const originChapters: readonly ChapterInfo[] = [
  { id: "chp1", startMs: 0, endMs: 1000, title: "Intro" },
];
const edited: readonly ChapterInfo[] = [{ id: "chp1", startMs: 0, endMs: 1000, title: "Opening" }];

const buildRow = (): TrackRow => {
  const track: Track = {
    audioFormat: "m4a",
    durationMs: 1000,
    tag: { title: "Song" },
    pictures: [],
    chapters: originChapters,
    additionalFields: {},
    warnings: [],
  };
  return { filePath: "/a.m4a", track, origin: track, dirty: false };
};

it("replaces the chapters and marks the row dirty", () => {
  const row = buildRow();
  const next = setChapters({ row, chapters: edited, overwriteChapterPictures: false });
  expect(next.track.chapters).toBe(edited);
  expect(next.dirty).toBe(true);
  expect(next).not.toHaveProperty("overwriteChapterPictures");
  expect(row.track.chapters).toBe(originChapters);
});

it("leaves the row clean when the chapters equal the origin", () => {
  const next = setChapters({
    row: buildRow(),
    chapters: [...originChapters],
    overwriteChapterPictures: false,
  });
  expect(next.dirty).toBe(false);
});

it("records the permission to remove chapter pictures with changed chapters", () => {
  const next = setChapters({ row: buildRow(), chapters: edited, overwriteChapterPictures: true });
  expect(next.overwriteChapterPictures).toBe(true);
});

it("does not record the permission when the chapters equal the origin", () => {
  const next = setChapters({
    row: buildRow(),
    chapters: [...originChapters],
    overwriteChapterPictures: true,
  });
  expect(next).not.toHaveProperty("overwriteChapterPictures");
});

it("clears an earlier permission when applied without it", () => {
  const permitted = setChapters({
    row: buildRow(),
    chapters: edited,
    overwriteChapterPictures: true,
  });
  const next = setChapters({ row: permitted, chapters: [], overwriteChapterPictures: false });
  expect(next).not.toHaveProperty("overwriteChapterPictures");
  expect(next.dirty).toBe(true);
});
