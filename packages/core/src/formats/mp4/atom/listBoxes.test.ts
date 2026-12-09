import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { listBoxes } from "./listBoxes.js";

/** Build a single atom (`size + type + payload`). */
const atom = (type: string, payload: Uint8Array = new Uint8Array(0)): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + payload.length, 0);
  head.write(type, 4, 4, "latin1");
  return Buffer.concat([head, payload]);
};

/** Build an atom in the extended-size form (`1 + type + 64-bit size + payload`). */
const largeAtom = (type: string, payload: Uint8Array): Buffer => {
  const head = Buffer.alloc(16);
  head.writeUInt32BE(1, 0);
  head.write(type, 4, 4, "latin1");
  head.writeBigUInt64BE(BigInt(16 + payload.length), 8);
  return Buffer.concat([head, payload]);
};

it("lists sibling boxes with their offsets, relative to the given range", () => {
  const source = Buffer.concat([Buffer.alloc(3), atom("tmcd", Buffer.alloc(4)), atom("chap")]);
  expect(listBoxes({ source, start: 3, end: source.length })).toEqual({
    boxes: [
      { type: "tmcd", offset: 3, size: 12, headerSize: 8, payloadOffset: 11, payloadSize: 4 },
      { type: "chap", offset: 15, size: 8, headerSize: 8, payloadOffset: 23, payloadSize: 0 },
    ],
    stoppedAt: 23,
  });
});

it("returns nothing for an empty range", () => {
  expect(listBoxes({ source: Buffer.alloc(4), start: 2, end: 2 })).toEqual({
    boxes: [],
    stoppedAt: 2,
  });
});

it("reads an extended-size box with its 16-byte header", () => {
  const source = Buffer.concat([largeAtom("chap", Buffer.alloc(8)), atom("tmcd")]);
  const { boxes, stoppedAt } = listBoxes({ source, start: 0, end: source.length });
  expect(
    boxes.map(({ type, size, headerSize, payloadSize }) => [type, size, headerSize, payloadSize]),
  ).toEqual([
    ["chap", 24, 16, 8],
    ["tmcd", 8, 8, 0],
  ]);
  expect(stoppedAt).toBe(source.length);
});

it("lets a size of 0 run to the end of the range", () => {
  const source = Buffer.concat([atom("tmcd"), atom("chap", Buffer.alloc(8))]);
  source.writeUInt32BE(0, 8);
  const { boxes } = listBoxes({ source, start: 0, end: source.length });
  expect(boxes[1]).toMatchObject({ type: "chap", size: 16, payloadSize: 8 });
});

it.each([
  ["a size smaller than the header", 4],
  ["a size running past the range", 64],
])("stops at %s and reports where", (_label, size) => {
  const source = Buffer.concat([atom("tmcd"), atom("chap", Buffer.alloc(4))]);
  source.writeUInt32BE(size, 8);
  const { boxes, stoppedAt } = listBoxes({ source, start: 0, end: source.length });
  expect(boxes.map((box) => box.type)).toEqual(["tmcd"]);
  expect(stoppedAt).toBe(8);
});

it("stops at an extended size that is truncated, too small or too large", () => {
  const truncated = atom("chap", Buffer.alloc(4));
  truncated.writeUInt32BE(1, 0);
  const tooSmall = largeAtom("chap", Buffer.alloc(4));
  tooSmall.writeBigUInt64BE(8n, 8);
  const tooLarge = largeAtom("chap", Buffer.alloc(4));
  tooLarge.writeBigUInt64BE(0xffff_ffff_ffff_ffffn, 8);
  for (const source of [truncated, tooSmall, tooLarge]) {
    expect(listBoxes({ source, start: 0, end: source.length })).toEqual({
      boxes: [],
      stoppedAt: 0,
    });
  }
});

it("leaves trailing bytes too short for a header unread", () => {
  const source = Buffer.concat([atom("chap"), Buffer.alloc(5)]);
  expect(listBoxes({ source, start: 0, end: source.length }).stoppedAt).toBe(8);
});
