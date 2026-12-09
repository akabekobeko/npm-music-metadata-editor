import { expect, it } from "vitest";
import type { AudioFormat } from "../../types.js";
import { MAX_VORBIS_COMMENT_CHAPTERS } from "./constants.js";
import {
  CHAPTER_SUPPORT_BY_FORMAT,
  getChapterSupport,
  WRITER_PENDING_FORMATS,
} from "./getChapterSupport.js";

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

// MP4 (Phase 4) and Vorbis Comment (Phase 2) flip to their final values in the
// change that adds their writer. Until then they must not claim support.
it.each<AudioFormat>(["mp4", "m4a", "flac", "ogg", "opus"])(
  "reports no support for %s while its chapter writer is pending",
  (format) => {
    expect(WRITER_PENDING_FORMATS.has(format)).toBe(true);
    expect(getChapterSupport(format)).toEqual({ supported: false, fields: [] });
  },
);

it.each<AudioFormat>(["mp4", "m4a"])("defines the final support of %s (MP4)", (format) => {
  expect(CHAPTER_SUPPORT_BY_FORMAT[format]).toEqual({
    supported: true,
    fields: ["endMs", "title"],
  });
  expect(CHAPTER_SUPPORT_BY_FORMAT[format].maxCount).toBeUndefined();
});

it.each<AudioFormat>(["flac", "ogg", "opus"])(
  "defines the final support of %s (Vorbis Comment)",
  (format) => {
    expect(CHAPTER_SUPPORT_BY_FORMAT[format]).toEqual({
      supported: true,
      fields: ["title", "url"],
      maxCount: 999,
    });
    expect(MAX_VORBIS_COMMENT_CHAPTERS).toBe(999);
  },
);

it("only marks formats without a chapter writer as pending", () => {
  expect([...WRITER_PENDING_FORMATS].sort()).toEqual(["flac", "m4a", "mp4", "ogg", "opus"]);
});
