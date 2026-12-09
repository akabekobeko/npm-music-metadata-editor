import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { atom, u32 } from "../../../../tests/helpers/buildMp4.js";
import { remapChunkOffsets } from "./remapChunkOffsets.js";

const stbl = (...tables: Uint8Array[]): Buffer =>
  atom("trak", atom("mdia", atom("minf", atom("stbl", atom("stsz", u32(0, 0, 0)), ...tables))));

it("returns the same bytes when there is no chunk offset table", () => {
  const bytes = atom("mvhd", Buffer.alloc(100));
  expect(remapChunkOffsets(bytes, (offset) => offset + 1)).toBe(bytes);
});

it("remaps every stco entry of a trak without changing its length", () => {
  const bytes = stbl(atom("stco", u32(0, 2, 100, 200)));
  const result = Buffer.from(remapChunkOffsets(bytes, (offset) => offset + 7));
  expect(result).toHaveLength(bytes.length);
  expect(result.subarray(-8).toString("hex")).toBe("0000006b000000cf");
  // The source is left as it was.
  expect(bytes.subarray(-8).toString("hex")).toBe("00000064000000c8");
});

it("remaps co64 entries as 64-bit values", () => {
  const bytes = stbl(atom("co64", u32(0, 1, 1, 5)));
  const result = Buffer.from(remapChunkOffsets(bytes, (offset) => offset + 1));
  expect(result.subarray(-8).toString("hex")).toBe("0000000100000006");
});

it("remaps the tables of several atoms in one run", () => {
  const bytes = Buffer.concat([
    atom("mvhd", Buffer.alloc(8)),
    stbl(atom("stco", u32(0, 1, 10))),
    stbl(atom("co64", u32(0, 1, 0, 20))),
  ]);
  const result = Buffer.from(remapChunkOffsets(bytes, (offset) => offset * 2));
  expect(result.readUInt32BE(result.length - 4)).toBe(40);
  expect(result.includes(u32(0, 1, 20))).toBe(true);
});

it("rejects an stco entry pushed past 32 bits", () => {
  const bytes = stbl(atom("stco", u32(0, 1, 0xffff_fff0)));
  expect(() => remapChunkOffsets(bytes, (offset) => offset + 0x100)).toThrow(
    expect.objectContaining({ name: "MmeError", code: "unsupported-feature" }),
  );
});
