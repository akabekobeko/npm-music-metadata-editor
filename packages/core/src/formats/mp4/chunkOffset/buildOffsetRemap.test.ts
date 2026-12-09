import { expect, it } from "vitest";
import { buildOffsetRemap } from "./buildOffsetRemap.js";

it("shifts offsets at or past the end of a single resized range, like a resized moov", () => {
  const remap = buildOffsetRemap([{ offset: 100, oldLength: 50, newLength: 80 }]);
  expect(remap(0)).toBe(0);
  expect(remap(99)).toBe(99);
  expect(remap(150)).toBe(180);
  expect(remap(1_000)).toBe(1_030);
});

it("moves offsets back when the range shrinks", () => {
  const remap = buildOffsetRemap([{ offset: 100, oldLength: 50, newLength: 20 }]);
  expect(remap(150)).toBe(120);
  expect(remap(99)).toBe(99);
});

it("leaves every offset alone when nothing changes size", () => {
  const remap = buildOffsetRemap([{ offset: 100, oldLength: 50, newLength: 50 }]);
  expect([0, 100, 150, 9_999].map(remap)).toEqual([0, 100, 150, 9_999]);
  expect(buildOffsetRemap([])(1_234)).toBe(1_234);
});

it("adds up every change in front of an offset: moov first, then an insertion into mdat", () => {
  const remap = buildOffsetRemap([
    { offset: 20, oldLength: 100, newLength: 160 },
    { offset: 128, oldLength: 0, newLength: 40 },
  ]);
  // Inside mdat, behind both changes.
  expect(remap(128)).toBe(228);
  expect(remap(500)).toBe(600);
  expect(remap(10)).toBe(10);
});

it("applies only the changes in front of an offset when moov comes last", () => {
  const remap = buildOffsetRemap([
    { offset: 28, oldLength: 0, newLength: 40 },
    { offset: 900, oldLength: 100, newLength: 160 },
  ]);
  expect(remap(28)).toBe(68);
  expect(remap(899)).toBe(939);
  expect(remap(1_000)).toBe(1_100);
});

it("mixes a deletion with an insertion", () => {
  const remap = buildOffsetRemap([
    { offset: 100, oldLength: 30, newLength: 0 },
    { offset: 200, oldLength: 0, newLength: 12 },
  ]);
  expect(remap(130)).toBe(100);
  expect(remap(199)).toBe(169);
  expect(remap(200)).toBe(182);
});

it("accepts the changes in any order", () => {
  const changes = [
    { offset: 200, oldLength: 0, newLength: 12 },
    { offset: 100, oldLength: 30, newLength: 0 },
  ];
  expect(buildOffsetRemap(changes)(250)).toBe(232);
  expect(changes[0]?.offset).toBe(200);
});

it("treats the first byte of a replaced range as the start of its replacement", () => {
  const remap = buildOffsetRemap([
    { offset: 50, oldLength: 10, newLength: 30 },
    { offset: 100, oldLength: 40, newLength: 8 },
  ]);
  expect(remap(100)).toBe(120);
  expect(remap(140)).toBe(128);
});

it("keeps an offset inside a replaced range inside the replacement", () => {
  const remap = buildOffsetRemap([{ offset: 100, oldLength: 40, newLength: 8 }]);
  expect(remap(103)).toBe(103);
  expect(remap(120)).toBe(108);
  expect(remap(139)).toBe(108);
});

it("pushes the byte an insertion lands in front of, ahead of a replacement at the same offset", () => {
  const remap = buildOffsetRemap([
    { offset: 100, oldLength: 20, newLength: 5 },
    { offset: 100, oldLength: 0, newLength: 7 },
  ]);
  expect(remap(100)).toBe(107);
  expect(remap(120)).toBe(112);
});
