import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { buildMp4, type Mp4Mdat } from "../../../../tests/helpers/buildMp4.js";
import { parseAtomTree } from "../../../formats/mp4/atom/parseAtomTree/parseAtomTree.js";
import { buildMdatEdits } from "./buildMdatEdits.js";

/** Build `moov` + one or more `mdat`s of 10 payload bytes each, in the given forms. */
const build = (...forms: Array<Mp4Mdat["form"]>) => {
  const { bytes } = buildMp4({
    layout: [
      "moov",
      ...forms.map((form, index) => ({
        pieces: [{ key: `p${index}`, bytes: Buffer.alloc(10, 0x41 + index) }],
        ...(form === undefined ? {} : { form }),
      })),
    ],
    tracks: [],
  });
  const mdats = parseAtomTree(bytes).filter((entry) => entry.type === "mdat");
  return { bytes, mdats };
};

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

it("returns nothing for no changes", () => {
  expect(buildMdatEdits(build(undefined).bytes, [])).toEqual([]);
});

it("adds a header edit that grows a 32-bit mdat size", () => {
  const { bytes, mdats } = build(undefined);
  const mdat = mdats[0] as (typeof mdats)[number];
  const inserted = Buffer.from("12345");
  const edits = buildMdatEdits(bytes, [
    { offset: mdat.payloadOffset, oldLength: 0, bytes: inserted, mdat },
  ]);
  expect(edits).toEqual([
    { offset: mdat.offset, oldLength: 4, bytes: expect.anything() },
    { offset: mdat.payloadOffset, oldLength: 0, bytes: inserted },
  ]);
  expect(hex(edits[0]?.bytes as Uint8Array)).toBe("00000017"); // 18 + 5
});

it("rewrites the 64-bit size of an extended mdat", () => {
  const { bytes, mdats } = build("large");
  const mdat = mdats[0] as (typeof mdats)[number];
  const edits = buildMdatEdits(bytes, [
    { offset: mdat.payloadOffset + 2, oldLength: 6, bytes: Buffer.from("x"), mdat },
  ]);
  expect(edits[0]).toMatchObject({ offset: mdat.offset + 8, oldLength: 8 });
  expect(hex(edits[0]?.bytes as Uint8Array)).toBe("0000000000000015"); // 26 - 5
});

it("leaves the header of an mdat that runs to the end of the file", () => {
  const { bytes, mdats } = build("toEnd");
  const mdat = mdats[0] as (typeof mdats)[number];
  const edits = buildMdatEdits(bytes, [
    { offset: mdat.payloadOffset, oldLength: 0, bytes: Buffer.from("12345"), mdat },
  ]);
  expect(edits).toHaveLength(1);
  expect(edits[0]?.offset).toBe(mdat.payloadOffset);
});

it("adds up the changes of one mdat and keeps separate mdats apart", () => {
  const { bytes, mdats } = build(undefined, undefined);
  const [first, second] = mdats as [(typeof mdats)[number], (typeof mdats)[number]];
  const edits = buildMdatEdits(bytes, [
    { offset: first.payloadOffset, oldLength: 4, bytes: new Uint8Array(0), mdat: first },
    { offset: first.payloadOffset + 6, oldLength: 0, bytes: Buffer.from("123"), mdat: first },
    { offset: second.payloadOffset, oldLength: 2, bytes: new Uint8Array(0), mdat: second },
  ]);
  const headers = edits.filter((edit) => edit.oldLength === 4 && edit.bytes.length === 4);
  expect(headers.map((edit) => [edit.offset, hex(edit.bytes)])).toEqual([
    [first.offset, "00000011"], // 18 - 4 + 3
    [second.offset, "00000010"], // 18 - 2
  ]);
  expect(edits).toHaveLength(5);
});

it("writes no header edit when the changes of an mdat cancel out", () => {
  const { bytes, mdats } = build(undefined);
  const mdat = mdats[0] as (typeof mdats)[number];
  const edits = buildMdatEdits(bytes, [
    { offset: mdat.payloadOffset, oldLength: 3, bytes: Buffer.from("abc"), mdat },
  ]);
  expect(edits).toEqual([{ offset: mdat.payloadOffset, oldLength: 3, bytes: Buffer.from("abc") }]);
});

it("drops a change that neither removes nor adds anything", () => {
  const { bytes, mdats } = build(undefined);
  const mdat = mdats[0] as (typeof mdats)[number];
  expect(
    buildMdatEdits(bytes, [
      { offset: mdat.payloadOffset, oldLength: 0, bytes: new Uint8Array(0), mdat },
    ]),
  ).toEqual([]);
});

it("rejects growing a 32-bit mdat past what its size field holds", () => {
  const { bytes, mdats } = build(undefined);
  const mdat = { ...(mdats[0] as (typeof mdats)[number]), size: 0xffff_fff0 };
  expect(() =>
    buildMdatEdits(bytes, [
      { offset: mdat.payloadOffset, oldLength: 0, bytes: Buffer.alloc(32), mdat },
    ]),
  ).toThrow(expect.objectContaining({ name: "MmeError", code: "unsupported-feature" }));
});
