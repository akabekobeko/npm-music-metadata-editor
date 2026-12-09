import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { truncateUtf8 } from "./truncateUtf8.js";

const decode = (bytes: Uint8Array): string => Buffer.from(bytes).toString("utf8");

it("returns the whole text when it fits", () => {
  expect(decode(truncateUtf8("Intro", 5))).toBe("Intro");
  expect(decode(truncateUtf8("", 0))).toBe("");
});

it("cuts single-byte text at the limit", () => {
  expect(decode(truncateUtf8("abcdef", 4))).toBe("abcd");
});

it.each([
  [5, "あ"],
  [6, "ああ"],
  [7, "ああ"],
  [8, "ああ"],
])("never splits a three-byte character (limit %i)", (limit, expected) => {
  expect(decode(truncateUtf8("あああ", limit))).toBe(expected);
});

it("never splits a four-byte character", () => {
  expect(decode(truncateUtf8("a😀b", 4))).toBe("a");
  expect(decode(truncateUtf8("a😀b", 5))).toBe("a😀");
});

it("returns nothing when not even the first character fits", () => {
  expect(truncateUtf8("あ", 2)).toHaveLength(0);
  expect(truncateUtf8("abc", 0)).toHaveLength(0);
});
