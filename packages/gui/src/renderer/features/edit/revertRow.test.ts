import type { Track } from "@mme/ipc";
import { expect, it } from "vitest";
import type { TrackRow } from "../tracks/types.js";
import { revertRow } from "./revertRow";

const buildRow = (): TrackRow => {
  const origin: Track = {
    audioFormat: "mp3",
    durationMs: 1000,
    tag: { title: "Original" },
    pictures: [],
    chapters: [],
    additionalFields: {},
    warnings: [],
  };
  const track: Track = { ...origin, tag: { ...origin.tag, title: "Edited" } };
  return { filePath: "/a.mp3", track, origin, dirty: true };
};

it("restores `track` to the origin snapshot and clears dirty", () => {
  const row = buildRow();
  const reverted = revertRow(row);
  expect(reverted.track).toBe(row.origin);
  expect(reverted.dirty).toBe(false);
});

it("restores the chapters of the origin snapshot", () => {
  const row = buildRow();
  const origin: Track = {
    ...row.origin,
    chapters: [{ id: "chp1", startMs: 0, endMs: 1000, title: "Intro" }],
  };
  const edited: TrackRow = { ...row, origin, track: { ...origin, chapters: [] } };
  expect(revertRow(edited).track.chapters).toBe(origin.chapters);
});

it("drops the permission to remove chapter pictures", () => {
  const row: TrackRow = { ...buildRow(), overwriteChapterPictures: true };
  expect(revertRow(row)).not.toHaveProperty("overwriteChapterPictures");
});
