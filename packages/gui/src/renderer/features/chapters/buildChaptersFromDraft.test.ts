import { normalizeChapters } from "@akabeko/music-metadata-editor";
import type { ChapterInfo } from "@mme/ipc";
import { expect, it } from "vitest";
import { buildChaptersFromDraft } from "./buildChaptersFromDraft.js";
import { chaptersToDraft } from "./chaptersToDraft.js";
import type { ChapterDraftRow } from "./types.js";

const picture = { kind: 0 as const, mimeType: "image/png", data: new Uint8Array([1, 2, 3]) };

/** Chapters with a gap between the first two, as ID3v2 can store. */
const origin: readonly ChapterInfo[] = [
  { id: "intro", startMs: 0, endMs: 9000, title: "Intro", picture },
  { id: "verse", startMs: 10_000, endMs: 20_000, title: "Verse", url: "https://example.com/" },
  { id: "outro", startMs: 20_000, endMs: 30_000 },
];

let keySeed = 0;
const row = (patch: Partial<ChapterDraftRow> & { start: string }): ChapterDraftRow => {
  keySeed += 1;
  return { key: `row${keySeed}`, title: "", url: "", ...patch };
};

it("returns no chapters for no rows", () => {
  expect(buildChaptersFromDraft({ rows: [], origin })).toEqual([]);
});

it("rebuilds an untouched draft into chapters equal to the origin", () => {
  const rows = chaptersToDraft(origin);
  expect(buildChaptersFromDraft({ rows, origin, durationMs: 60_000 })).toEqual(origin);
});

it("keeps id, picture and endMs when only the title changes", () => {
  const rows = chaptersToDraft(origin).map((r) =>
    r.sourceId === "intro" ? { ...r, title: "Opening" } : r,
  );
  const built = buildChaptersFromDraft({ rows, origin, durationMs: 60_000 });
  expect(built[0]).toEqual({ id: "intro", startMs: 0, endMs: 9000, title: "Opening", picture });
  expect(built.slice(1)).toEqual(origin.slice(1));
});

it("leaves an empty title and url out of the chapter", () => {
  const rows = chaptersToDraft(origin).map((r) => ({ ...r, title: "", url: "" }));
  const built = buildChaptersFromDraft({ rows, origin });
  expect(built.every((chapter) => !("title" in chapter) && !("url" in chapter))).toBe(true);
});

it("fills endMs again for a moved row and for the rows around it", () => {
  const rows = chaptersToDraft(origin).map((r) =>
    r.sourceId === "verse" ? { ...r, start: "00:00:12.000" } : r,
  );
  const built = buildChaptersFromDraft({ rows, origin, durationMs: 60_000 });
  expect(built.map(({ id, startMs, endMs }) => ({ id, startMs, endMs }))).toEqual([
    { id: "intro", startMs: 0, endMs: 12_000 },
    { id: "verse", startMs: 12_000, endMs: 20_000 },
    { id: "outro", startMs: 20_000, endMs: 60_000 },
  ]);
});

it("fills endMs again for the row before a removed chapter", () => {
  const rows = chaptersToDraft(origin).filter((r) => r.sourceId !== "verse");
  const built = buildChaptersFromDraft({ rows, origin, durationMs: 60_000 });
  expect(built.map(({ id, endMs }) => ({ id, endMs }))).toEqual([
    { id: "intro", endMs: 20_000 },
    { id: "outro", endMs: 30_000 },
  ]);
});

it("sorts rows by start and numbers new chapters past the ids in use", () => {
  const taken: readonly ChapterInfo[] = [{ id: "chp1", startMs: 0, endMs: 5000, title: "Kept" }];
  const rows = [
    row({ start: "0:20", title: "Third" }),
    ...chaptersToDraft(taken),
    row({ start: "0:10", title: "Second" }),
  ];
  const built = buildChaptersFromDraft({ rows, origin: taken, durationMs: 30_000 });
  expect(built).toEqual([
    { id: "chp1", startMs: 0, endMs: 10_000, title: "Kept" },
    { id: "chp2", startMs: 10_000, endMs: 20_000, title: "Second" },
    { id: "chp3", startMs: 20_000, endMs: 30_000, title: "Third" },
  ]);
});

it.each([
  ["unknown", undefined],
  ["not after the last start", 5000],
])("closes the last chapter at its own start when the duration is %s", (_label, durationMs) => {
  const rows = [row({ start: "0:00" }), row({ start: "0:05" })];
  const built = buildChaptersFromDraft({
    rows,
    origin: [],
    ...(durationMs === undefined ? {} : { durationMs }),
  });
  expect(built.map(({ startMs, endMs }) => ({ startMs, endMs }))).toEqual([
    { startMs: 0, endMs: 5000 },
    { startMs: 5000, endMs: 5000 },
  ]);
});

it("matches core's normalizeChapters for rows without a source", () => {
  const rows = [
    row({ start: "1:30", title: "C" }),
    row({ start: "0:00", title: "A" }),
    row({ start: "0:45.5", title: "B", url: "https://example.com/b" }),
  ];
  const drafts = [
    { startMs: 90_000, title: "C" },
    { startMs: 0, title: "A" },
    { startMs: 45_500, title: "B", url: "https://example.com/b" },
  ];
  expect(buildChaptersFromDraft({ rows, origin: [], durationMs: 120_000 })).toEqual(
    normalizeChapters({ chapters: drafts, durationMs: 120_000 }),
  );
});

it("ignores a sourceId that is not in the origin", () => {
  const built = buildChaptersFromDraft({
    rows: [row({ start: "0:00", sourceId: "gone", title: "A" })],
    origin: [],
  });
  expect(built).toEqual([{ id: "chp1", startMs: 0, endMs: 0, title: "A" }]);
});

it("leaves out rows whose start cannot be read", () => {
  const built = buildChaptersFromDraft({
    rows: [row({ start: "0:00" }), row({ start: "soon" })],
    origin: [],
  });
  expect(built).toHaveLength(1);
});

it("flattens a hierarchy into its leaves, keeping their ids", () => {
  const nested: readonly ChapterInfo[] = [
    {
      id: "part1",
      startMs: 0,
      endMs: 2000,
      title: "Part 1",
      subChapters: [
        { id: "a", startMs: 0, endMs: 1000, title: "A" },
        { id: "b", startMs: 1000, endMs: 2000, title: "B" },
      ],
    },
  ];
  expect(buildChaptersFromDraft({ rows: chaptersToDraft(nested), origin: nested })).toEqual([
    { id: "a", startMs: 0, endMs: 1000, title: "A" },
    { id: "b", startMs: 1000, endMs: 2000, title: "B" },
  ]);
});
