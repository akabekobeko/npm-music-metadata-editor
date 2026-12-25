import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { invertChapter } from "../../tests/helpers/invertChapter.js";
// Importing mme registers all built-in formats as a side effect.
import { loadTrack, saveTrack, writeMetadata } from "../mme.js";

const fixturePath = (rel: string): string =>
  resolve(import.meta.dirname, "../../tests/fixtures", rel);

it("loadTrack → saveTrack → loadTrack preserves edited title (mp3)", async () => {
  const bytes = await readFile(fixturePath("mp3/v23-basic.mp3"));
  const original = await loadTrack(bytes);
  const edited = { ...original, tag: { ...original.tag, title: "Roundtrip MP3" } };
  const rebuilt = await saveTrack(edited, { source: bytes });
  expect(rebuilt).toBeInstanceOf(Uint8Array);
  if (rebuilt === undefined) {
    return;
  }

  const reloaded = await loadTrack(rebuilt);
  expect(reloaded.tag.title).toBe("Roundtrip MP3");
});

it("loadTrack → saveTrack → loadTrack preserves edited title (flac)", async () => {
  const bytes = await readFile(fixturePath("flac/basic.flac"));
  const original = await loadTrack(bytes);
  const edited = { ...original, tag: { ...original.tag, title: "Roundtrip FLAC" } };
  const rebuilt = await saveTrack(edited, { source: bytes });
  if (rebuilt === undefined) {
    expect.fail("expected rebuilt bytes for buffer source");
  }

  const reloaded = await loadTrack(rebuilt);
  expect(reloaded.tag.title).toBe("Roundtrip FLAC");
});

it("loadTrack → saveTrack → loadTrack preserves edited title (mp4)", async () => {
  const bytes = await readFile(fixturePath("mp4/basic.m4a"));
  const original = await loadTrack(bytes);
  const edited = { ...original, tag: { ...original.tag, title: "Roundtrip MP4" } };
  const rebuilt = await saveTrack(edited, { source: bytes });
  if (rebuilt === undefined) {
    expect.fail("expected rebuilt bytes for buffer source");
  }

  const reloaded = await loadTrack(rebuilt);
  expect(reloaded.tag.title).toBe("Roundtrip MP4");
});

it("loadTrack → saveTrack → loadTrack preserves edited title (ogg vorbis)", async () => {
  const bytes = await readFile(fixturePath("ogg/vorbis-basic.ogg"));
  const original = await loadTrack(bytes);
  const edited = { ...original, tag: { ...original.tag, title: "Roundtrip OGG" } };
  const rebuilt = await saveTrack(edited, { source: bytes });
  if (rebuilt === undefined) {
    expect.fail("expected rebuilt bytes for buffer source");
  }

  const reloaded = await loadTrack(rebuilt);
  expect(reloaded.tag.title).toBe("Roundtrip OGG");
});

it("loadTrack populates the default empty additionalFields and warnings", async () => {
  const bytes = await readFile(fixturePath("mp3/v23-basic.mp3"));
  const track = await loadTrack(bytes);
  expect(track.additionalFields).toEqual({});
  expect(track.warnings).toEqual([]);
});

it("loadTrack → saveTrack → loadTrack preserves edited producer (mp3, involved-people frame)", async () => {
  const bytes = await readFile(fixturePath("mp3/v23-basic.mp3"));
  const original = await loadTrack(bytes);
  const edited = { ...original, tag: { ...original.tag, producer: "Roundtrip Producer" } };
  const rebuilt = await saveTrack(edited, { source: bytes });
  if (rebuilt === undefined) {
    expect.fail("expected rebuilt bytes for buffer source");
  }

  const reloaded = await loadTrack(rebuilt);
  expect(reloaded.tag.producer).toBe("Roundtrip Producer");
});

it("loadTrack → saveTrack → loadTrack preserves edited producer (flac)", async () => {
  const bytes = await readFile(fixturePath("flac/basic.flac"));
  const original = await loadTrack(bytes);
  const edited = { ...original, tag: { ...original.tag, producer: "Roundtrip Producer" } };
  const rebuilt = await saveTrack(edited, { source: bytes });
  if (rebuilt === undefined) {
    expect.fail("expected rebuilt bytes for buffer source");
  }

  const reloaded = await loadTrack(rebuilt);
  expect(reloaded.tag.producer).toBe("Roundtrip Producer");
});

it.each([
  ["flac", "flac/basic.flac"],
  ["m4a", "mp4/basic.m4a"],
  ["ape", "ape/basic.ape"],
  ["ogg vorbis", "ogg/vorbis-basic.ogg"],
  ["wma", "wma/extended-only.wma"],
  ["mp3", "mp3/v23-basic.mp3"],
])("saveTrack deletes a numeric field set to null (%s)", async (_label, rel) => {
  const bytes = await readFile(fixturePath(rel));
  const original = await loadTrack(bytes);
  const withBpm = await saveTrack(
    { ...original, tag: { ...original.tag, bpm: 128 } },
    { source: bytes },
  );
  if (withBpm === undefined) {
    expect.fail("expected rebuilt bytes for buffer source");
  }

  expect((await loadTrack(withBpm)).tag.bpm).toBe(128);

  const track = await loadTrack(withBpm);
  const cleared = await saveTrack(
    { ...track, tag: { ...track.tag, bpm: null } },
    { source: withBpm },
  );
  if (cleared === undefined) {
    expect.fail("expected rebuilt bytes for buffer source");
  }

  const reloaded = await loadTrack(cleared);
  expect(reloaded.tag.bpm).toBeUndefined();
  expect(reloaded.tag.title).toBe(track.tag.title);
});

it.each([
  ["mp3", "mp3/v23-basic.mp3"],
  ["wav", "wav/list-info.wav"],
  ["aiff", "aiff/native.aiff"],
  ["flac", "flac/basic.flac"],
  ["ogg vorbis", "ogg/vorbis-basic.ogg"],
  ["opus", "ogg/opus-basic.opus"],
  ["ape", "ape/basic.ape"],
  ["m4a", "mp4/basic.m4a"],
  ["wma", "wma/content-only.wma"],
])("saveTrack round-trips a half-star rating (%s)", async (_label, rel) => {
  const bytes = await readFile(fixturePath(rel));
  const original = await loadTrack(bytes);
  const rated = await saveTrack(
    { ...original, tag: { ...original.tag, rating: 0.7 } },
    { source: bytes },
  );
  if (rated === undefined) {
    expect.fail("expected rebuilt bytes for buffer source");
  }

  const reloaded = await loadTrack(rated);
  // WMA quantizes to 0..99, so allow a small deviation there.
  expect(reloaded.tag.rating).toBeCloseTo(0.7, 1);
  expect(reloaded.tag.title).toBe(original.tag.title);
});

it("saves a tag edit to an mp4 with chapter pictures without touching its chapters", async () => {
  const bytes = await readFile(fixturePath("mp4/chapters-quicktime-pictures.m4a"));
  const original = await loadTrack(bytes);
  expect(original.chapters).toHaveLength(3);
  expect(original.warnings.map((warning) => warning.code)).toEqual(["mp4-chapter-pictures"]);

  // The loaded track hands its chapters back; they are unchanged, so nothing is rewritten.
  const rebuilt = await saveTrack(
    { ...original, tag: { ...original.tag, title: "Roundtrip pictures" } },
    { source: bytes },
  );
  if (rebuilt === undefined) {
    expect.fail("expected rebuilt bytes for buffer source");
  }

  const reloaded = await loadTrack(rebuilt);
  expect(reloaded.tag.title).toBe("Roundtrip pictures");
  expect(reloaded.chapters).toEqual(original.chapters);
  expect(reloaded.warnings.map((warning) => warning.code)).toEqual(["mp4-chapter-pictures"]);
});

it("rejects edited chapters for an mp4 with chapter pictures until overwriting is allowed", async () => {
  const bytes = await readFile(fixturePath("mp4/chapters-quicktime-pictures.m4a"));
  const original = await loadTrack(bytes);
  const edited = {
    ...original,
    chapters: original.chapters.map((chapter) => ({
      ...chapter,
      title: `${chapter.title} (edited)`,
    })),
  };
  await expect(saveTrack(edited, { source: bytes })).rejects.toMatchObject({
    name: "MmeError",
    code: "chapter-pictures-present",
  });

  const rebuilt = await saveTrack(edited, { source: bytes, overwriteChapterPictures: true });
  if (rebuilt === undefined) {
    expect.fail("expected rebuilt bytes for buffer source");
  }

  const reloaded = await loadTrack(rebuilt);
  expect(reloaded.chapters.map((chapter) => chapter.title)).toEqual(
    edited.chapters.map((chapter) => chapter.title),
  );
  expect(reloaded.warnings).toEqual([]);
});

it("ignores overwriteChapterPictures for formats other than mp4", async () => {
  const bytes = await readFile(fixturePath("flac/basic.flac"));
  const original = await loadTrack(bytes);
  const edited = {
    ...original,
    chapters: [{ id: "chp1", startMs: 0, endMs: 1_000, title: "Intro" }],
  };
  const plain = await saveTrack(edited, { source: bytes });
  const allowed = await saveTrack(edited, { source: bytes, overwriteChapterPictures: true });
  expect(allowed).toEqual(plain);
});

it("loadTrack → saveTrack → loadTrack round-trips chapters (mp4, m4b)", async () => {
  for (const name of ["mp4/basic.m4a", "mp4/chapters-both.m4b"]) {
    const bytes = await readFile(fixturePath(name));
    const original = await loadTrack(bytes);
    const chapters = [
      { id: "chp1", startMs: 0, endMs: 2_000, title: "Intro" },
      { id: "chp2", startMs: 2_000, endMs: 9_000, title: "本編" },
    ];
    const rebuilt = await saveTrack({ ...original, chapters }, { source: bytes });
    if (rebuilt === undefined) {
      expect.fail("expected rebuilt bytes for buffer source");
    }

    const reloaded = await loadTrack(rebuilt);
    expect(reloaded.chapters).toEqual(chapters);
    expect(reloaded.audioFormat).toBe(original.audioFormat);
    expect(reloaded.warnings).toEqual([]);
  }
});

/**
 * Build a file whose second chapter (`ch1`) ends before it starts.
 *
 * @param rel - Fixture to start from, relative to `tests/fixtures`.
 * @returns The file bytes: `ch0` 0 - 1000 ms, `ch1` 3000 - 2000 ms.
 */
const withInvertedChapter = async (rel: string): Promise<Uint8Array> => {
  const written = await writeMetadata(fixturePath(rel), {
    tag: {},
    chapters: [
      { id: "ch0", startMs: 0, endMs: 1000, title: "Intro" },
      { id: "ch1", startMs: 2000, endMs: 3000, title: "Body" },
    ],
  });
  return invertChapter({ bytes: written, id: "ch1", startMs: 2000, endMs: 3000 });
};

const ID3V2_FIXTURES = [
  ["mp3", "mp3/v24-with-extras.mp3"],
  ["wav", "wav/id3.wav"],
  ["aiff", "aiff/id3.aiff"],
] as const;

it.each(ID3V2_FIXTURES)(
  "saves a tag edit to a file whose own chapter ends before it starts (%s, issue #149)",
  async (_format, rel) => {
    const source = await withInvertedChapter(rel);
    const track = await loadTrack(source);
    expect(track.chapters[1]).toMatchObject({ id: "ch1", startMs: 3000, endMs: 2000 });

    const saved = await saveTrack({ ...track, tag: { ...track.tag, title: "New" } }, { source });
    if (saved === undefined) {
      throw new Error("expected saveTrack to return the rebuilt bytes");
    }

    const reloaded = await loadTrack(saved);
    expect(reloaded.tag.title).toBe("New");
    expect(reloaded.chapters).toEqual(track.chapters);
  },
);

it.each(ID3V2_FIXTURES)(
  "still rejects an edited chapter list that keeps the invalid chapter (%s)",
  async (_format, rel) => {
    const source = await withInvertedChapter(rel);
    const track = await loadTrack(source);
    const chapters = track.chapters.map((chapter) =>
      chapter.id === "ch0" ? { ...chapter, title: "Renamed" } : chapter,
    );
    await expect(saveTrack({ ...track, chapters }, { source })).rejects.toMatchObject({
      name: "MmeError",
      code: "invalid-tag",
      message: expect.stringContaining('chapter "ch1"'),
    });
  },
);
