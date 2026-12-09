import type { Atom } from "../atom/types.js";
import { buildAtom } from "./buildAtom.js";
import { concat } from "./concat.js";
import { sliceAtom } from "./sliceAtom.js";

/** Arguments for {@link buildUdtaAtom}. */
type Args = {
  /** Whole-file bytes. */
  source: Uint8Array;
  /** The original `udta` atom (or `undefined` to build one fresh). */
  udta: Atom | undefined;
  /** The newly built `meta` atom bytes. */
  newMeta: Uint8Array;
  /**
   * Replace the Nero chapters: the existing `chpl` is dropped and `chpl`,
   * when given, is added. Omit to keep an existing `chpl` exactly as it is.
   */
  neroChapters?: { chpl?: Uint8Array };
};

/**
 * Rebuild the `udta` atom replacing (or inserting) its `meta` child, and its
 * `chpl` child when the Nero chapters are being rewritten.
 *
 * `meta` always comes last; a new `chpl` sits right before it.
 *
 * @returns The complete `udta` atom bytes.
 */
export const buildUdtaAtom = ({ source, udta, newMeta, neroChapters }: Args): Uint8Array => {
  const otherChildren =
    udta?.children
      ?.filter((c) => c.type !== "meta" && (neroChapters === undefined || c.type !== "chpl"))
      .map((c) => sliceAtom(source, c)) ?? [];
  const chpl = neroChapters?.chpl === undefined ? [] : [neroChapters.chpl];
  return buildAtom("udta", concat([...otherChildren, ...chpl, newMeta]));
};
