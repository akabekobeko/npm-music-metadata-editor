import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { parseAtomTree } from "../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import { readNeroChapters } from "./readNeroChapters.js";

/** Build a single atom (`size + type + payload`). */
const atom = (type: string, ...parts: Uint8Array[]): Buffer => {
  const payload = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + payload.length, 0);
  head.write(type, 4, 4, "latin1");
  return Buffer.concat([head, payload]);
};

/** Build one `chpl` entry: u64 start (100 ns units), u8 title length, title. */
const entry = (start: bigint, title: string): Buffer => {
  const text = Buffer.from(title, "utf8");
  const head = Buffer.alloc(9);
  head.writeBigUInt64BE(start, 0);
  head.writeUInt8(text.length, 8);
  return Buffer.concat([head, text]);
};

/** Build the `chpl` payload head: version + flags, the unknown u32 when version is not 0, count. */
const head = (version: number, count: number): Buffer =>
  Buffer.from(version === 0 ? [0, 0, 0, 0, count] : [version, 0, 0, 0, 0, 0, 0, 0, count]);

/** Wrap a `chpl` payload as `moov.udta.chpl` and read it. */
const read = (...chplPayload: Uint8Array[]): ReturnType<typeof readNeroChapters> => {
  const source = atom("moov", atom("udta", atom("chpl", ...chplPayload)));
  return readNeroChapters(source, parseAtomTree(source));
};

it("reads a version 0 chpl, where the count follows the flags directly", () => {
  const result = read(head(0, 2), entry(0n, "Intro"), entry(150_000_000n, "終章"));
  expect(result).toEqual({
    found: true,
    chapters: [
      { startMs: 0, title: "Intro" },
      { startMs: 15_000, title: "終章" },
    ],
    warnings: [],
  });
});

it("skips the four unknown bytes of a version 1 chpl", () => {
  const result = read(head(1, 2), entry(10_500_000n, "One"), entry(20_000_000n, "Two"));
  expect(result.chapters).toEqual([
    { startMs: 1_050, title: "One" },
    { startMs: 2_000, title: "Two" },
  ]);
  expect(result.warnings).toEqual([]);
});

it("treats any non-zero version like version 1", () => {
  const result = read(head(2, 1), entry(0n, "Only"));
  expect(result.chapters).toEqual([{ startMs: 0, title: "Only" }]);
});

it("reports no chapters when there is no chpl atom", () => {
  const source = atom("moov", atom("udta", atom("meta", Buffer.alloc(4))));
  expect(readNeroChapters(source, parseAtomTree(source))).toEqual({
    found: false,
    chapters: [],
    warnings: [],
  });
});

it("ignores a chpl that sits under a trak instead of moov.udta", () => {
  const source = atom("moov", atom("trak", atom("udta", atom("chpl", head(0, 1), entry(0n, "x")))));
  expect(readNeroChapters(source, parseAtomTree(source)).found).toBe(false);
});

it("reads a chpl that declares zero chapters", () => {
  expect(read(head(1, 0))).toEqual({ found: true, chapters: [], warnings: [] });
});

it("reads the format maximum of 255 chapters", () => {
  const entries = Array.from({ length: 255 }, (_, index) =>
    entry(BigInt(index) * 10_000_000n, `Chapter ${index + 1}`),
  );
  const result = read(head(1, 255), ...entries);
  expect(result.chapters).toHaveLength(255);
  expect(result.chapters[254]).toEqual({ startMs: 254_000, title: "Chapter 255" });
  expect(result.warnings).toEqual([]);
});

it("keeps a chapter whose title is empty", () => {
  const result = read(head(0, 2), entry(0n, ""), entry(10_000_000n, "Named"));
  expect(result.chapters).toEqual([
    { startMs: 0, title: "" },
    { startMs: 1_000, title: "Named" },
  ]);
});

it("reads a title of the maximum 255 bytes", () => {
  const title = "a".repeat(255);
  expect(read(head(0, 1), entry(0n, title)).chapters).toEqual([{ startMs: 0, title }]);
});

it("keeps every chapter whatever its start time, in file order", () => {
  const result = read(head(0, 3), entry(50_000_000n, "b"), entry(0n, "a"), entry(0n, "a2"));
  expect(result.chapters.map((chapter) => chapter.startMs)).toEqual([5_000, 0, 0]);
});

it("rounds 100 ns units to the nearest millisecond", () => {
  const result = read(head(0, 3), entry(4_999n, "a"), entry(5_000n, "b"), entry(14_999n, "c"));
  expect(result.chapters.map((chapter) => chapter.startMs)).toEqual([0, 1, 1]);
});

it("converts a start time that needs all 64 bits without losing the scale", () => {
  const result = read(head(0, 1), entry(0xffff_ffff_ffff_ffffn, "far"));
  expect(result.chapters).toEqual([{ startMs: 1_844_674_407_370_955, title: "far" }]);
});

it("stops with a warning when a title length runs past the atom", () => {
  const cut = entry(10_000_000n, "cut");
  cut.writeUInt8(200, 8);
  const result = read(head(0, 3), entry(0n, "Intro"), cut);
  expect(result.found).toBe(true);
  expect(result.chapters).toEqual([{ startMs: 0, title: "Intro" }]);
  expect(result.warnings).toEqual([
    {
      severity: "warn",
      code: "mp4-chapter-malformed",
      message: "Nero chapters (chpl): read 1 of 3, chapter 2 runs past the atom",
    },
  ]);
});

it("stops with a warning when the atom ends inside a start time", () => {
  const result = read(head(0, 2), entry(0n, "Intro"), Buffer.alloc(5));
  expect(result.chapters).toEqual([{ startMs: 0, title: "Intro" }]);
  expect(result.warnings).toHaveLength(1);
  expect(result.warnings[0]?.message).toContain("read 1 of 2");
});

it("reports a chpl whose first chapter is cut off as not found", () => {
  const result = read(head(0, 2), Buffer.alloc(5));
  expect(result.found).toBe(false);
  expect(result.chapters).toEqual([]);
  expect(result.warnings).toEqual([
    {
      severity: "warn",
      code: "mp4-chapter-malformed",
      message: "Nero chapters (chpl): read 0 of 2, chapter 1 runs past the atom",
    },
  ]);
});

it("stops with a warning when the count exceeds the chapters present", () => {
  const result = read(head(0, 255), entry(0n, "Only"));
  expect(result.chapters).toHaveLength(1);
  expect(result.warnings[0]?.code).toBe("mp4-chapter-malformed");
});

it.each([
  ["an empty payload", Buffer.alloc(0)],
  ["a version 0 payload without a count", Buffer.from([0, 0, 0, 0])],
  ["a version 1 payload without a count", Buffer.from([1, 0, 0, 0, 0, 0, 0, 0])],
])("warns and reads nothing from %s", (_, payload) => {
  expect(read(payload)).toEqual({
    found: false,
    chapters: [],
    warnings: [
      {
        severity: "warn",
        code: "mp4-chapter-malformed",
        message: "Nero chapters (chpl): skipped, the atom is too short",
      },
    ],
  });
});
