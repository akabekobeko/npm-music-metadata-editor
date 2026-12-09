import { CHAPTER_KEY_PATTERN } from "./constants.js";

/**
 * Report whether a Vorbis Comment key carries a chapter field
 * (`CHAPTER<n>`, `CHAPTER<n>NAME` or `CHAPTER<n>URL`, case-insensitive).
 *
 * Shared by the readers (which entries form chapters) and the writers (which
 * existing entries a new chapter list replaces).
 *
 * @param key - Entry key as it appears in the file.
 * @returns `true` when the entry belongs to a chapter.
 */
export const isChapterKey = (key: string): boolean => CHAPTER_KEY_PATTERN.test(key);
