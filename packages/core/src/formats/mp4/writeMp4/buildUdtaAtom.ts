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
 * The children keep their order, and `meta` stays where it was (it goes last
 * when there was none). A new `chpl` goes last, so after `meta`: CoreAudio
 * reads `meta` only while nothing comes before it in `udta`, and ignores the
 * gapless information (`iTunSMPB`) of a file where `chpl` comes first.
 *
 * @returns The complete `udta` atom bytes.
 */
export const buildUdtaAtom = ({ source, udta, newMeta, neroChapters }: Args): Uint8Array => {
  const children =
    udta?.children?.filter((c) => neroChapters === undefined || c.type !== "chpl") ?? [];
  const firstMeta = children.find((c) => c.type === "meta");
  const kept = children
    .filter((c) => c.type !== "meta" || c === firstMeta)
    .map((c) => (c === firstMeta ? newMeta : sliceAtom(source, c)));
  const meta = firstMeta === undefined ? [newMeta] : [];
  const chpl = neroChapters?.chpl === undefined ? [] : [neroChapters.chpl];
  return buildAtom("udta", concat([...kept, ...meta, ...chpl]));
};
