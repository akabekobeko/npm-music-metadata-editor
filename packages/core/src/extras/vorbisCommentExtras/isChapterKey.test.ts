import { expect, it } from "vitest";
import { isChapterKey } from "./isChapterKey.js";

it.each([
  "CHAPTER001",
  "CHAPTER000",
  "CHAPTER999",
  "CHAPTER1",
  "CHAPTER01",
  "CHAPTER001NAME",
  "CHAPTER001URL",
  "CHAPTER7NAME",
  "chapter001",
  "chapter001name",
  "Chapter001Url",
])("accepts %s", (key) => {
  expect(isChapterKey(key)).toBe(true);
});

it.each([
  "CHAPTER",
  "CHAPTERS",
  "CHAPTERNAME",
  "CHAPTER0001",
  "CHAPTER0001NAME",
  "CHAPTER001FOO",
  "CHAPTER001NAMES",
  "CHAPTER001NAMEURL",
  "CHAPTER 001",
  "CHAPTER001 ",
  "XCHAPTER001",
  "CHAPTER-01",
  "CHAPTER001\nNAME",
  "TITLE",
  "",
])("rejects %j", (key) => {
  expect(isChapterKey(key)).toBe(false);
});

it("gives the same answer on repeated calls", () => {
  expect([1, 2, 3].map(() => isChapterKey("CHAPTER001"))).toEqual([true, true, true]);
});
