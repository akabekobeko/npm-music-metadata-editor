import { expect, it } from "vitest";
import type { AudioFormat } from "../../types.js";
import { MAX_VORBIS_COMMENT_CHAPTERS } from "./constants.js";
import { CHAPTER_SUPPORT_BY_FORMAT, getChapterSupport } from "./getChapterSupport.js";

it.each<AudioFormat>(["mp3", "wav", "aiff"])("reports full support for %s (ID3v2)", (format) => {
  expect(getChapterSupport(format)).toEqual({
    supported: true,
    fields: ["endMs", "title", "url", "picture", "subChapters"],
  });
  expect(getChapterSupport(format).maxCount).toBeUndefined();
});

it.each<AudioFormat>(["wma", "ape"])("reports no support for %s", (format) => {
  expect(getChapterSupport(format)).toEqual({ supported: false, fields: [] });
  expect(CHAPTER_SUPPORT_BY_FORMAT[format]).toEqual({ supported: false, fields: [] });
});

it.each<AudioFormat>(["flac", "ogg", "opus"])(
  "reports title / url support for %s (Vorbis Comment)",
  (format) => {
    expect(getChapterSupport(format)).toEqual({
      supported: true,
      fields: ["title", "url"],
      maxCount: 999,
    });
    expect(MAX_VORBIS_COMMENT_CHAPTERS).toBe(999);
  },
);

it.each<AudioFormat>(["mp4", "m4a"])(
  "reports endMs / title support without a count limit for %s (MP4)",
  (format) => {
    expect(getChapterSupport(format)).toEqual({
      supported: true,
      fields: ["endMs", "title"],
      cappedCopy: { name: "Nero list", maxCount: 255 },
    });
    expect(getChapterSupport(format).maxCount).toBeUndefined();
  },
);

it("answers from the per-format table", () => {
  for (const format of Object.keys(CHAPTER_SUPPORT_BY_FORMAT) as AudioFormat[]) {
    expect(getChapterSupport(format)).toBe(CHAPTER_SUPPORT_BY_FORMAT[format]);
  }
});
