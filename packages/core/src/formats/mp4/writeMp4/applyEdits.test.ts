import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { applyEdits } from "./applyEdits.js";

const SOURCE = Buffer.from("0123456789");

/** Apply edits to {@link SOURCE} and return the result as text. */
const apply = (...edits: Array<[offset: number, oldLength: number, text: string]>): string =>
  Buffer.from(
    applyEdits(
      SOURCE,
      edits.map(([offset, oldLength, text]) => ({ offset, oldLength, bytes: Buffer.from(text) })),
    ),
  ).toString();

it("returns a copy of the source for no edits", () => {
  const result = applyEdits(SOURCE, []);
  expect(Buffer.from(result).toString()).toBe("0123456789");
});

it("inserts, replaces and deletes", () => {
  expect(apply([3, 0, "abc"])).toBe("012abc3456789");
  expect(apply([3, 2, "abc"])).toBe("012abc56789");
  expect(apply([3, 2, ""])).toBe("01256789");
});

it("edits the very start and the very end", () => {
  expect(apply([0, 0, "<"], [10, 0, ">"])).toBe("<0123456789>");
  expect(apply([0, 10, ""])).toBe("");
});

it("applies several edits whatever order they are given in", () => {
  expect(apply([8, 1, "X"], [2, 3, "ab"], [5, 0, "+"])).toBe("01ab+567X9");
});

it("applies edits that share an offset in the order given, insertions first", () => {
  expect(apply([4, 0, "a"], [4, 0, "b"])).toBe("0123ab456789");
  expect(apply([4, 2, "R"], [4, 0, "i"])).toBe("0123iR6789");
});

it("accepts edits that touch end to start", () => {
  expect(apply([2, 2, "a"], [4, 2, "b"])).toBe("01ab6789");
});

it.each([
  [
    "overlapping edits",
    [
      [2, 4, "a"],
      [4, 1, "b"],
    ],
  ],
  [
    "an insertion inside a replaced range",
    [
      [2, 4, "a"],
      [3, 0, "b"],
    ],
  ],
  ["an edit running past the end", [[8, 5, "a"]]],
] as const)("rejects %s", (_label, edits) => {
  expect(() => apply(...(edits as unknown as Array<[number, number, string]>))).toThrow(
    expect.objectContaining({ name: "MmeError", code: "unsupported-feature" }),
  );
});
