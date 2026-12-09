import type { Track } from "@mme/ipc";
import { expect, it } from "vitest";
import { isTrackDirty } from "./isTrackDirty";

const baseTrack = (): Track => ({
  audioFormat: "mp3",
  durationMs: 1000,
  tag: { title: "Hello", year: 2024 },
  pictures: [],
  chapters: [],
  additionalFields: {},
  warnings: [],
});

it("returns false when origin and track share identical tag values", () => {
  const origin = baseTrack();
  const track: Track = { ...origin, tag: { ...origin.tag } };
  expect(isTrackDirty(track, origin)).toBe(false);
});

it("returns true when a tag value changes", () => {
  const origin = baseTrack();
  const track: Track = { ...origin, tag: { ...origin.tag, title: "Goodbye" } };
  expect(isTrackDirty(track, origin)).toBe(true);
});

it("returns true when a tag is removed", () => {
  const origin = baseTrack();
  const track: Track = { ...origin, tag: { title: origin.tag.title } };
  expect(isTrackDirty(track, origin)).toBe(true);
});

it("returns true when a tag is added", () => {
  const origin = baseTrack();
  const track: Track = { ...origin, tag: { ...origin.tag, artist: "New" } };
  expect(isTrackDirty(track, origin)).toBe(true);
});

it("returns true when a picture is added", () => {
  const origin = baseTrack();
  const track: Track = {
    ...origin,
    pictures: [{ mimeType: "image/jpeg", kind: 3, data: new Uint8Array(4) }],
  };
  expect(isTrackDirty(track, origin)).toBe(true);
});

it("returns false when picture descriptors match", () => {
  const picture = { mimeType: "image/jpeg" as const, kind: 3 as const, data: new Uint8Array(4) };
  const origin: Track = { ...baseTrack(), pictures: [picture] };
  const track: Track = {
    ...origin,
    pictures: [{ mimeType: "image/jpeg", kind: 3, data: new Uint8Array(4) }],
  };
  expect(isTrackDirty(track, origin)).toBe(false);
});

it("returns true when lyrics differ", () => {
  const origin = baseTrack();
  const track: Track = { ...origin, lyrics: { unsynchronized: "Hi" } };
  expect(isTrackDirty(track, origin)).toBe(true);
});

it("treats undefined lyrics and an empty LyricsInfo as equal", () => {
  const origin = baseTrack();
  const track: Track = { ...origin, lyrics: {} };
  expect(isTrackDirty(track, origin)).toBe(false);
});

it("returns true when a chapter is added, removed or changed", () => {
  const chapter = { id: "chp1", startMs: 0, endMs: 1000, title: "Intro" };
  const origin: Track = { ...baseTrack(), chapters: [chapter] };
  expect(isTrackDirty({ ...origin, chapters: [] }, origin)).toBe(true);
  expect(isTrackDirty({ ...origin, chapters: [chapter, { ...chapter, id: "chp2" }] }, origin)).toBe(
    true,
  );
  expect(isTrackDirty({ ...origin, chapters: [{ ...chapter, title: "Opening" }] }, origin)).toBe(
    true,
  );
});

it("returns true when only a nested chapter differs", () => {
  const nested = (title: string): Track["chapters"] => [
    {
      id: "toc",
      startMs: 0,
      endMs: 1000,
      subChapters: [{ id: "chp1", startMs: 0, endMs: 1000, title }],
    },
  ];
  const origin: Track = { ...baseTrack(), chapters: nested("Intro") };
  expect(isTrackDirty({ ...origin, chapters: nested("Opening") }, origin)).toBe(true);
});

it("returns false when the chapters are rebuilt with the same content", () => {
  const origin: Track = {
    ...baseTrack(),
    chapters: [{ id: "chp1", startMs: 0, endMs: 1000, title: "Intro" }],
  };
  const track: Track = { ...origin, chapters: origin.chapters.map((chapter) => ({ ...chapter })) };
  expect(isTrackDirty(track, origin)).toBe(false);
});
