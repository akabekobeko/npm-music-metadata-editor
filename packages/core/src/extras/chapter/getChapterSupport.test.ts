import { expect, it } from "vitest";
import type { AudioFormat } from "../../types.js";
import { MAX_ID3V2_CHAPTERS, MAX_VORBIS_COMMENT_CHAPTERS } from "./constants.js";
import { CHAPTER_SUPPORT_BY_FORMAT, getChapterSupport } from "./getChapterSupport.js";

it.each<AudioFormat>(["mp3", "wav", "aiff"])(
  "reports every field but the hierarchy, up to 255 chapters, for %s (ID3v2)",
  (format) => {
    expect(getChapterSupport(format)).toEqual({
      supported: true,
      fields: ["endMs", "title", "url", "picture"],
      maxCount: 255,
    });
    expect(MAX_ID3V2_CHAPTERS).toBe(255);
  },
);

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
