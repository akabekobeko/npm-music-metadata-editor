import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { readSampleTable } from "./readSampleTable.js";

/** Build a single atom (`size + type + payload`). */
const atom = (type: string, ...parts: Uint8Array[]): Buffer => {
  const payload = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + payload.length, 0);
  head.write(type, 4, 4, "latin1");
  return Buffer.concat([head, payload]);
};

/** Encode big-endian u32 values. */
const u32 = (...values: number[]): Buffer => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => {
    out.writeUInt32BE(value, index * 4);
  });

  return out;
};

/** Build `stts` from `[sample count, duration]` runs. */
const stts = (...runs: [number, number][]): Buffer =>
  atom("stts", u32(0, runs.length, ...runs.flat()));

/** Build `stsc` from `[first chunk, samples per chunk]` runs. */
const stsc = (...runs: [number, number][]): Buffer =>
  atom("stsc", u32(0, runs.length, ...runs.flatMap((run) => [...run, 1])));

/** Build `stsz` with one size per sample. */
const stsz = (...sizes: number[]): Buffer => atom("stsz", u32(0, 0, sizes.length, ...sizes));

/** Build `stsz` with one size shared by `count` samples. */
const uniformStsz = (size: number, count: number): Buffer => atom("stsz", u32(0, size, count));

/** Build `stco` from 32-bit chunk offsets. */
const stco = (...offsets: number[]): Buffer => atom("stco", u32(0, offsets.length, ...offsets));

/** Build `co64` from 64-bit chunk offsets. */
const co64 = (...offsets: bigint[]): Buffer => {
  const entries = Buffer.alloc(offsets.length * 8);
  offsets.forEach((offset, index) => {
    entries.writeBigUInt64BE(offset, index * 8);
  });

  return atom("co64", u32(0, offsets.length), entries);
};

/**
 * Read a sample table from a file made of the `stbl` built from `tables`,
 * padded with zero bytes up to `fileSize`.
 */
const read = (fileSize: number, ...tables: Uint8Array[]): ReturnType<typeof readSampleTable> => {
  const stbl = atom("stbl", ...tables);
  const source = Buffer.concat([stbl, Buffer.alloc(Math.max(0, fileSize - stbl.length))]);
  return readSampleTable(source, parseAtomTree(stbl)[0] as Atom);
};

it("places the samples of a single chunk one after another (stco)", () => {
  const result = read(
    1_000,
    stts([1, 100], [1, 200], [1, 300]),
    stsc([1, 3]),
    stsz(10, 20, 30),
    stco(500),
  );
  expect(result).toEqual({
    ok: true,
    declaredCount: 3,
    samples: [
      { offset: 500, size: 10, durationTicks: 100 },
      { offset: 510, size: 20, durationTicks: 200 },
      { offset: 530, size: 30, durationTicks: 300 },
    ],
  });
});

it("reads 64-bit chunk offsets (co64)", () => {
  const result = read(1_000, stts([2, 100]), stsc([1, 2]), stsz(10, 20), co64(700n));
  expect(result).toMatchObject({
    ok: true,
    samples: [
      { offset: 700, size: 10 },
      { offset: 710, size: 20 },
    ],
  });
});

it("prefers stco when both stco and co64 are present", () => {
  const result = read(1_000, stts([1, 1]), stsc([1, 1]), stsz(4), co64(900n), stco(600));
  expect(result).toMatchObject({ ok: true, samples: [{ offset: 600 }] });
});

it("spreads samples over several chunks following the stsc runs", () => {
  // Chunks 1-2 hold two samples each, chunks 3-4 hold one each.
  const result = read(
    2_000,
    stts([6, 10]),
    stsc([1, 2], [3, 1]),
    stsz(1, 2, 3, 4, 5, 6),
    stco(1_000, 1_100, 1_200, 1_300),
  );
  expect(result.ok && result.samples.map((sample) => sample.offset)).toEqual([
    1_000, 1_001, 1_100, 1_103, 1_200, 1_300,
  ]);
});

it("ignores chunks beyond the declared samples", () => {
  const result = read(1_000, stts([1, 10]), stsc([1, 1]), stsz(4), stco(500, 5_000_000));
  expect(result).toMatchObject({ ok: true, samples: [{ offset: 500, size: 4 }] });
});

it("expands a uniform stsz size to every sample", () => {
  const result = read(1_000, stts([3, 50]), stsc([1, 3]), uniformStsz(8, 3), stco(400));
  expect(result).toEqual({
    ok: true,
    declaredCount: 3,
    samples: [
      { offset: 400, size: 8, durationTicks: 50 },
      { offset: 408, size: 8, durationTicks: 50 },
      { offset: 416, size: 8, durationTicks: 50 },
    ],
  });
});

it("expands stts runs and skips empty ones", () => {
  const result = read(
    1_000,
    stts([2, 100], [0, 999], [1, 300]),
    stsc([1, 3]),
    stsz(1, 1, 1),
    stco(500),
  );
  expect(result.ok && result.samples.map((sample) => sample.durationTicks)).toEqual([
    100, 100, 300,
  ]);
});

it("returns no samples for an empty table", () => {
  expect(read(500, stts(), stsc(), stsz(), stco())).toEqual({
    ok: true,
    declaredCount: 0,
    samples: [],
  });
});

it("accepts a sample that ends exactly at the end of the file", () => {
  expect(read(600, stts([1, 1]), stsc([1, 1]), stsz(100), stco(500)).ok).toBe(true);
});

it("fails when a sample runs past the end of the file", () => {
  expect(read(599, stts([2, 1]), stsc([1, 2]), stsz(10, 100), stco(490))).toEqual({
    ok: false,
    reason: "sample 2 lies outside the file",
  });
});

it("fails when a chunk offset points past the end of the file", () => {
  const result = read(600, stts([1, 1]), stsc([1, 1]), stsz(1), co64(0xffff_ffff_ffff_fff0n));
  expect(result).toEqual({ ok: false, reason: "sample 1 lies outside the file" });
});

it.each([
  ["stts", [stsc([1, 1]), stsz(1), stco(500)]],
  ["stsc", [stts([1, 1]), stsz(1), stco(500)]],
  ["stsz", [stts([1, 1]), stsc([1, 1]), stco(500)]],
  ["stco and co64", [stts([1, 1]), stsc([1, 1]), stsz(1)]],
])("fails when %s is missing", (_, tables) => {
  expect(read(1_000, ...tables)).toEqual({
    ok: false,
    reason: "stts, stsc, stsz or stco / co64 is missing",
  });
});

it.each([
  ["stts", [atom("stts", u32(0, 1_000, 1, 1)), stsc([1, 1]), stsz(1), stco(500)]],
  ["stsc", [stts([1, 1]), atom("stsc", u32(0, 1_000, 1, 1, 1)), stsz(1), stco(500)]],
  ["stsz", [stts([1, 1]), stsc([1, 1]), atom("stsz", u32(0, 0, 1_000, 1)), stco(500)]],
  ["stco", [stts([1, 1]), stsc([1, 1]), stsz(1), atom("stco", u32(0, 1_000, 500))]],
  ["co64", [stts([1, 1]), stsc([1, 1]), stsz(1), atom("co64", u32(0, 2, 0, 500))]],
])("fails when %s declares more entries than its payload holds", (name, tables) => {
  expect(read(1_000, ...tables)).toEqual({
    ok: false,
    reason: `${name} declares more entries than it holds`,
  });
});

it.each([
  ["stts", [atom("stts", u32(0)), stsc([1, 1]), stsz(1), stco(500)]],
  ["stsc", [stts([1, 1]), atom("stsc"), stsz(1), stco(500)]],
  ["stsz", [stts([1, 1]), stsc([1, 1]), atom("stsz", u32(0, 0)), stco(500)]],
  ["stco", [stts([1, 1]), stsc([1, 1]), stsz(1), atom("stco", u32(0))]],
])("fails when %s is too short for its header", (name, tables) => {
  expect(read(1_000, ...tables)).toEqual({ ok: false, reason: `${name} is too short` });
});

it("fails when stts covers fewer samples than stsz declares", () => {
  expect(read(1_000, stts([1, 1]), stsc([1, 2]), stsz(1, 1), stco(500))).toEqual({
    ok: false,
    reason: "stts covers fewer samples than stsz declares",
  });
});

it("fails when the chunks hold fewer samples than stsz declares", () => {
  expect(read(1_000, stts([3, 1]), stsc([1, 1]), stsz(1, 1, 1), stco(500, 600))).toEqual({
    ok: false,
    reason: "the chunks hold fewer samples than stsz declares",
  });
});

it("fails when stsc does not describe the first chunk", () => {
  expect(read(1_000, stts([1, 1]), stsc([2, 1]), stsz(1), stco(500, 600))).toEqual({
    ok: false,
    reason: "stsc does not cover the first chunk",
  });
});

it("fails without looping when a run declares zero samples per chunk", () => {
  expect(read(1_000, stts([1, 1]), stsc([1, 0]), stsz(1), stco(500, 600)).ok).toBe(false);
});

it("caps the samples at 10,000 and reports the declared count", () => {
  // Counts near the u32 maximum: the work must follow the cap, not the claim.
  const result = read(
    20_000,
    stts([0xffff_ffff, 1]),
    stsc([1, 0xffff_ffff]),
    uniformStsz(1, 0xffff_ffff),
    stco(5_000),
  );
  expect(result.ok && result.samples).toHaveLength(10_000);
  expect(result.ok && result.declaredCount).toBe(0xffff_ffff);
  expect(result.ok && result.samples[9_999]).toEqual({
    offset: 14_999,
    size: 1,
    durationTicks: 1,
  });
});

it("fails when overlapping samples add up to more than the file", () => {
  // 100 chunks all pointing at the same 60 bytes of a 1,000-byte file.
  const offsets = Array.from({ length: 100 }, () => 500);
  const result = read(1_000, stts([100, 1]), stsc([1, 1]), uniformStsz(60, 100), stco(...offsets));
  expect(result).toEqual({ ok: false, reason: "the samples add up to more than the file" });
});

it("accepts overlapping samples as long as they fit the file in total", () => {
  const result = read(1_000, stts([2, 1]), stsc([1, 1]), uniformStsz(60, 2), stco(500, 500));
  expect(result.ok && result.samples.map((sample) => sample.offset)).toEqual([500, 500]);
});
