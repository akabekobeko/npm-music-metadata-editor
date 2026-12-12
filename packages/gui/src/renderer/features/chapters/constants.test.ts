import { MP4_CHAPTER_PICTURES_WARNING_CODE } from "@akabeko/music-metadata-editor";
import { expect, it } from "vitest";
import { CHAPTER_PICTURES_WARNING_CODE } from "./constants.js";

it("uses the warning code core attaches for chapter pictures", () => {
  expect(CHAPTER_PICTURES_WARNING_CODE).toBe(MP4_CHAPTER_PICTURES_WARNING_CODE);
});
