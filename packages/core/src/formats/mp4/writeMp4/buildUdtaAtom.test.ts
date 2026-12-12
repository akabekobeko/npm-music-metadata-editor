import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { listBoxes } from "../atom/listBoxes.js";
import { parseAtomTree } from "../atom/parseAtomTree/parseAtomTree.js";
import { buildAtom } from "./buildAtom.js";
import { buildUdtaAtom } from "./buildUdtaAtom.js";

const ascii = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, "latin1"));

const NEW_META = buildAtom("meta", ascii("\0\0\0\0NEW"));
const NEW_CHPL = buildAtom("chpl", ascii("NEW-CHPL"));

/** A `udta` atom holding `children`, parsed the way the writer sees it. */
const parseUdta = (...children: Uint8Array[]) => {
  const source = buildAtom("udta", Buffer.concat(children));
  const udta = parseAtomTree(source)[0];
  return { source, udta };
};

/** The children of a built `udta`, as `type:payload` strings. */
const childrenOf = (udta: Uint8Array): string[] =>
  listBoxes({ source: udta, start: 8, end: udta.length }).boxes.map(
    (box) =>
      `${box.type}:${Buffer.from(udta.subarray(box.payloadOffset, box.payloadOffset + box.payloadSize)).toString("latin1")}`,
  );

it("builds a udta from nothing, with chpl after meta", () => {
  const built = buildUdtaAtom({
    source: new Uint8Array(),
    udta: undefined,
    newMeta: NEW_META,
    neroChapters: { chpl: NEW_CHPL },
  });
  expect(childrenOf(built)).toEqual(["meta:\0\0\0\0NEW", "chpl:NEW-CHPL"]);
});

it("replaces meta where it was and keeps the order of the other children", () => {
  const { source, udta } = parseUdta(
    buildAtom("meta", ascii("\0\0\0\0OLD")),
    buildAtom("name", ascii("N")),
    buildAtom("chpl", ascii("OLD-CHPL")),
  );
  const built = buildUdtaAtom({ source, udta, newMeta: NEW_META });
  expect(childrenOf(built)).toEqual(["meta:\0\0\0\0NEW", "name:N", "chpl:OLD-CHPL"]);
});

it("adds meta last when the udta had none", () => {
  const { source, udta } = parseUdta(buildAtom("name", ascii("N")));
  const built = buildUdtaAtom({ source, udta, newMeta: NEW_META });
  expect(childrenOf(built)).toEqual(["name:N", "meta:\0\0\0\0NEW"]);
});

it("puts a new chpl last, after meta, and drops the old one", () => {
  const { source, udta } = parseUdta(
    buildAtom("chpl", ascii("OLD-CHPL")),
    buildAtom("meta", ascii("\0\0\0\0OLD")),
    buildAtom("name", ascii("N")),
  );
  const built = buildUdtaAtom({
    source,
    udta,
    newMeta: NEW_META,
    neroChapters: { chpl: NEW_CHPL },
  });
  expect(childrenOf(built)).toEqual(["meta:\0\0\0\0NEW", "name:N", "chpl:NEW-CHPL"]);
});

it("drops chpl without adding one when the chapters are removed", () => {
  const { source, udta } = parseUdta(
    buildAtom("meta", ascii("\0\0\0\0OLD")),
    buildAtom("chpl", ascii("OLD-CHPL")),
  );
  const built = buildUdtaAtom({ source, udta, newMeta: NEW_META, neroChapters: {} });
  expect(childrenOf(built)).toEqual(["meta:\0\0\0\0NEW"]);
});

it("keeps a single meta when the udta had more than one", () => {
  const { source, udta } = parseUdta(
    buildAtom("name", ascii("N")),
    buildAtom("meta", ascii("\0\0\0\0ONE")),
    buildAtom("meta", ascii("\0\0\0\0TWO")),
  );
  const built = buildUdtaAtom({ source, udta, newMeta: NEW_META });
  expect(childrenOf(built)).toEqual(["name:N", "meta:\0\0\0\0NEW"]);
});

it("leaves an old chpl in front of meta when the chapters are not rewritten", () => {
  const { source, udta } = parseUdta(
    buildAtom("chpl", ascii("OLD-CHPL")),
    buildAtom("meta", ascii("\0\0\0\0OLD")),
  );
  const built = buildUdtaAtom({ source, udta, newMeta: NEW_META });
  expect(childrenOf(built)).toEqual(["chpl:OLD-CHPL", "meta:\0\0\0\0NEW"]);
});

it("replaces a meta between other children and drops every old chpl", () => {
  const { source, udta } = parseUdta(
    buildAtom("chpl", ascii("ONE")),
    buildAtom("name", ascii("A")),
    buildAtom("meta", ascii("\0\0\0\0OLD")),
    buildAtom("chpl", ascii("TWO")),
    buildAtom("cprt", ascii("B")),
    buildAtom("meta", ascii("\0\0\0\0TWO")),
  );
  const built = buildUdtaAtom({
    source,
    udta,
    newMeta: NEW_META,
    neroChapters: { chpl: NEW_CHPL },
  });
  expect(childrenOf(built)).toEqual(["name:A", "meta:\0\0\0\0NEW", "cprt:B", "chpl:NEW-CHPL"]);
});
