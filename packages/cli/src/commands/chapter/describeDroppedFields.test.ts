import { type ChapterInfo, getChapterSupport, PictureKind } from "@akabeko/music-metadata-editor";
import { expect, it } from "vitest";
import { describeDroppedFields } from "./describeDroppedFields.js";

const picture = { kind: PictureKind.Other, mimeType: "image/png", data: new Uint8Array([1]) };

/** Build `count` consecutive one-second chapters. */
const sequence = (count: number): ChapterInfo[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `chp${i + 1}`,
    startMs: i * 1000,
    endMs: (i + 1) * 1000,
    title: `Chapter ${i + 1}`,
  }));

const rich: readonly ChapterInfo[] = [
  { id: "chp1", startMs: 0, endMs: 1000, title: "A", url: "https://example.com/a", picture },
  { id: "chp2", startMs: 1000, endMs: 2000, title: "B", picture },
  { id: "chp3", startMs: 2000, endMs: 3000, title: "C", picture },
];

it("reports nothing when the format keeps every field", () => {
  expect(
    describeDroppedFields({ chapters: rich, support: getChapterSupport("mp3"), formatName: "MP3" }),
  ).toEqual([]);
});

it("reports nothing for plain chapters, even though endMs is not stored", () => {
  expect(
    describeDroppedFields({
      chapters: sequence(3),
      support: getChapterSupport("flac"),
      formatName: "FLAC",
    }),
  ).toEqual([]);
});

it("reports dropped pictures for Vorbis Comment, which keeps the url", () => {
  expect(
    describeDroppedFields({
      chapters: rich,
      support: getChapterSupport("flac"),
      formatName: "FLAC",
    }),
  ).toEqual(["FLAC cannot store chapter pictures; 3 dropped"]);
});

it("reports dropped urls and pictures for MP4", () => {
  expect(
    describeDroppedFields({ chapters: rich, support: getChapterSupport("m4a"), formatName: "M4A" }),
  ).toEqual([
    "M4A cannot store chapter URLs; 1 dropped",
    "M4A cannot store chapter pictures; 3 dropped",
  ]);
});

it("reports the flattened hierarchy and counts fields on the leaves only", () => {
  const nested: readonly ChapterInfo[] = [
    {
      id: "part1",
      startMs: 0,
      endMs: 2000,
      title: "Part 1",
      picture,
      subChapters: [
        { id: "a", startMs: 0, endMs: 1000, title: "A", picture },
        { id: "b", startMs: 1000, endMs: 2000, title: "B" },
      ],
    },
  ];
  expect(
    describeDroppedFields({
      chapters: nested,
      support: getChapterSupport("ogg"),
      formatName: "OGG",
    }),
  ).toEqual([
    "OGG cannot store nested chapters; 1 parent chapter dropped",
    "OGG cannot store chapter pictures; 1 dropped",
  ]);
  expect(
    describeDroppedFields({
      chapters: nested,
      support: getChapterSupport("mp3"),
      formatName: "MP3",
    }),
  ).toEqual(["MP3 cannot store nested chapters; 1 parent chapter dropped"]);
});

it("reports chapters past the count limit of ID3v2", () => {
  const support = getChapterSupport("mp3");
  expect(describeDroppedFields({ chapters: sequence(255), support, formatName: "MP3" })).toEqual(
    [],
  );
  expect(describeDroppedFields({ chapters: sequence(300), support, formatName: "MP3" })).toEqual([
    "MP3 stores at most 255 chapters; 45 not written",
  ]);
});

it("reports chapters past the format's count limit", () => {
  const support = getChapterSupport("flac");
  expect(describeDroppedFields({ chapters: sequence(999), support, formatName: "FLAC" })).toEqual(
    [],
  );
  expect(describeDroppedFields({ chapters: sequence(1001), support, formatName: "FLAC" })).toEqual([
    "FLAC stores at most 999 chapters; 2 not written",
  ]);
});

it("counts only the chapters missing from the saved file when its count is known", () => {
  const support = getChapterSupport("mp3");
  const chapters = sequence(300);
  expect(describeDroppedFields({ chapters, support, formatName: "MP3", storedCount: 300 })).toEqual(
    [],
  );
  expect(describeDroppedFields({ chapters, support, formatName: "MP3", storedCount: 255 })).toEqual(
    ["MP3 stores at most 255 chapters; 45 not written"],
  );
});

it("reports chapters past the limit of the Nero copy of MP4", () => {
  const support = getChapterSupport("m4a");
  expect(describeDroppedFields({ chapters: sequence(255), support, formatName: "M4A" })).toEqual(
    [],
  );
  expect(describeDroppedFields({ chapters: sequence(260), support, formatName: "M4A" })).toEqual([
    "M4A stores at most 255 chapters in the Nero list; 5 not written there",
  ]);
});
