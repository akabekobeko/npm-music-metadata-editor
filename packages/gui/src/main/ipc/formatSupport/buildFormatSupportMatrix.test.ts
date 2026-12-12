import { expect, it } from "vitest";
import { buildFormatSupportMatrix } from "./buildFormatSupportMatrix.js";

it("matches the snapshot of supported formats", () => {
  const matrix = buildFormatSupportMatrix();
  const summary = matrix.map((entry) => ({
    format: entry.format,
    tagFieldCount: entry.writableTagFields.length,
    supportsPictures: entry.supportsPictures,
    supportsChapters: entry.supportsChapters,
    chapterFields: entry.chapterFields.join(","),
    maxChapters: entry.maxChapters,
    chapterCappedCopy: entry.chapterCappedCopy,
    firstChapterStartsAtZero: entry.firstChapterStartsAtZero,
    supportsLyrics: entry.supportsLyrics,
    supportsPictureKind: entry.supportsPictureKind,
  }));

  expect(summary).toMatchInlineSnapshot(`
    [
      {
        "chapterCappedCopy": undefined,
        "chapterFields": "endMs,title,url,picture,subChapters",
        "firstChapterStartsAtZero": false,
        "format": "mp3",
        "maxChapters": undefined,
        "supportsChapters": true,
        "supportsLyrics": true,
        "supportsPictureKind": true,
        "supportsPictures": true,
        "tagFieldCount": 27,
      },
      {
        "chapterCappedCopy": undefined,
        "chapterFields": "title,url",
        "firstChapterStartsAtZero": false,
        "format": "flac",
        "maxChapters": 999,
        "supportsChapters": true,
        "supportsLyrics": true,
        "supportsPictureKind": true,
        "supportsPictures": true,
        "tagFieldCount": 27,
      },
      {
        "chapterCappedCopy": {
          "maxCount": 255,
          "name": "Nero list",
        },
        "chapterFields": "endMs,title",
        "firstChapterStartsAtZero": true,
        "format": "mp4",
        "maxChapters": undefined,
        "supportsChapters": true,
        "supportsLyrics": true,
        "supportsPictureKind": false,
        "supportsPictures": true,
        "tagFieldCount": 27,
      },
      {
        "chapterCappedCopy": {
          "maxCount": 255,
          "name": "Nero list",
        },
        "chapterFields": "endMs,title",
        "firstChapterStartsAtZero": true,
        "format": "m4a",
        "maxChapters": undefined,
        "supportsChapters": true,
        "supportsLyrics": true,
        "supportsPictureKind": false,
        "supportsPictures": true,
        "tagFieldCount": 27,
      },
      {
        "chapterCappedCopy": undefined,
        "chapterFields": "title,url",
        "firstChapterStartsAtZero": false,
        "format": "ogg",
        "maxChapters": 999,
        "supportsChapters": true,
        "supportsLyrics": true,
        "supportsPictureKind": true,
        "supportsPictures": true,
        "tagFieldCount": 27,
      },
      {
        "chapterCappedCopy": undefined,
        "chapterFields": "title,url",
        "firstChapterStartsAtZero": false,
        "format": "opus",
        "maxChapters": 999,
        "supportsChapters": true,
        "supportsLyrics": true,
        "supportsPictureKind": true,
        "supportsPictures": true,
        "tagFieldCount": 27,
      },
      {
        "chapterCappedCopy": undefined,
        "chapterFields": "endMs,title,url,picture,subChapters",
        "firstChapterStartsAtZero": false,
        "format": "wav",
        "maxChapters": undefined,
        "supportsChapters": true,
        "supportsLyrics": true,
        "supportsPictureKind": true,
        "supportsPictures": true,
        "tagFieldCount": 27,
      },
      {
        "chapterCappedCopy": undefined,
        "chapterFields": "endMs,title,url,picture,subChapters",
        "firstChapterStartsAtZero": false,
        "format": "aiff",
        "maxChapters": undefined,
        "supportsChapters": true,
        "supportsLyrics": true,
        "supportsPictureKind": true,
        "supportsPictures": true,
        "tagFieldCount": 27,
      },
      {
        "chapterCappedCopy": undefined,
        "chapterFields": "",
        "firstChapterStartsAtZero": false,
        "format": "wma",
        "maxChapters": undefined,
        "supportsChapters": false,
        "supportsLyrics": true,
        "supportsPictureKind": true,
        "supportsPictures": true,
        "tagFieldCount": 27,
      },
      {
        "chapterCappedCopy": undefined,
        "chapterFields": "",
        "firstChapterStartsAtZero": false,
        "format": "ape",
        "maxChapters": undefined,
        "supportsChapters": false,
        "supportsLyrics": true,
        "supportsPictureKind": true,
        "supportsPictures": true,
        "tagFieldCount": 27,
      },
    ]
  `);
});

it("includes title and artist in every format's writable fields", () => {
  const matrix = buildFormatSupportMatrix();
  for (const entry of matrix) {
    expect(entry.writableTagFields).toContain("title");
    expect(entry.writableTagFields).toContain("artist");
  }
});

it("returns a fresh array on every call", () => {
  expect(buildFormatSupportMatrix()).not.toBe(buildFormatSupportMatrix());
});
