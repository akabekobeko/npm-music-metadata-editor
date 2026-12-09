import type { ChapterInfo } from "@mme/ipc";
import { expect, it } from "vitest";
import { areChaptersEqual } from "./areChaptersEqual";

const chapter = (overrides: Partial<ChapterInfo> = {}): ChapterInfo => ({
  id: "chp1",
  startMs: 0,
  endMs: 1000,
  title: "Intro",
  ...overrides,
});

const picture = (...bytes: number[]): NonNullable<ChapterInfo["picture"]> => ({
  mimeType: "image/jpeg",
  kind: 3,
  data: new Uint8Array(bytes),
});

it("treats two empty lists and the same reference as equal", () => {
  const list = [chapter()];
  expect(areChaptersEqual([], [])).toBe(true);
  expect(areChaptersEqual(list, list)).toBe(true);
});

it("treats structurally identical lists as equal", () => {
  expect(
    areChaptersEqual([chapter(), chapter({ id: "chp2" })], [chapter(), chapter({ id: "chp2" })]),
  ).toBe(true);
});

it("detects a difference in length or order", () => {
  const first = chapter();
  const second = chapter({ id: "chp2", startMs: 1000, endMs: 2000 });
  expect(areChaptersEqual([first], [first, second])).toBe(false);
  expect(areChaptersEqual([first, second], [second, first])).toBe(false);
});

it.each([
  ["id", { id: "other" }],
  ["startMs", { startMs: 1 }],
  ["endMs", { endMs: 999 }],
  ["title", { title: "Outro" }],
  ["url", { url: "https://example.com/" }],
] as const)("detects a difference in %s", (_field, overrides) => {
  expect(areChaptersEqual([chapter()], [chapter(overrides)])).toBe(false);
});

it("distinguishes a missing title from an empty one", () => {
  const { title: _title, ...untitled } = chapter();
  expect(areChaptersEqual([untitled], [chapter({ title: "" })])).toBe(false);
});

it("compares chapter pictures by their bytes", () => {
  const withPicture = chapter({ picture: picture(1, 2, 3) });
  expect(areChaptersEqual([withPicture], [chapter({ picture: picture(1, 2, 3) })])).toBe(true);
  expect(areChaptersEqual([withPicture], [chapter({ picture: picture(1, 2, 4) })])).toBe(false);
  expect(areChaptersEqual([withPicture], [chapter({ picture: picture(1, 2) })])).toBe(false);
  expect(areChaptersEqual([withPicture], [chapter()])).toBe(false);
});

it("detects a difference in the picture descriptor", () => {
  const base = chapter({ picture: picture(1) });
  expect(
    areChaptersEqual([base], [chapter({ picture: { ...picture(1), mimeType: "image/png" } })]),
  ).toBe(false);
  expect(
    areChaptersEqual([base], [chapter({ picture: { ...picture(1), description: "x" } })]),
  ).toBe(false);
});

it("compares sub-chapters recursively", () => {
  const nested = (title: string): ChapterInfo =>
    chapter({ subChapters: [chapter({ id: "a", subChapters: [chapter({ id: "b", title })] })] });
  expect(areChaptersEqual([nested("Deep")], [nested("Deep")])).toBe(true);
  expect(areChaptersEqual([nested("Deep")], [nested("Changed")])).toBe(false);
});

it("treats a missing sub-chapter list like an empty one", () => {
  expect(areChaptersEqual([chapter()], [chapter({ subChapters: [] })])).toBe(true);
  expect(areChaptersEqual([chapter()], [chapter({ subChapters: [chapter({ id: "a" })] })])).toBe(
    false,
  );
});
