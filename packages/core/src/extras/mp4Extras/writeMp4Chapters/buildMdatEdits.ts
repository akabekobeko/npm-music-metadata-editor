import { Buffer } from "node:buffer";
import { createMmeError } from "../../../errors/mmeError.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { BOX_HEADER_SIZE } from "../../../formats/mp4/constants.js";
import type { ByteEdit } from "../../../formats/mp4/writeMp4/types.js";

/** A change to the payload of one `mdat`. */
export type MdatChange = ByteEdit & {
  /** The `mdat` whose payload the range lies in. */
  readonly mdat: Atom;
};

/**
 * Turn changes to `mdat` payloads into file edits, adding the edit that keeps
 * each `mdat` header's size in step.
 *
 * The three size forms are handled as they are found: a 32-bit size is
 * rewritten in place, a 64-bit `largesize` likewise, and a size of 0 ("to the
 * end of the file") is left alone. A change that adds and removes nothing is
 * dropped.
 *
 * @param source - Whole-file bytes (where atom offsets point).
 * @param changes - Payload changes; several may share one `mdat`.
 * @returns The payload edits plus one header edit per resized `mdat`.
 * @throws {@link MmeError} (`unsupported-feature`) when a 32-bit `mdat` would
 *   grow past what its size field can hold.
 */
export const buildMdatEdits = (source: Uint8Array, changes: readonly MdatChange[]): ByteEdit[] => {
  const view = Buffer.from(source.buffer, source.byteOffset, source.byteLength);
  const effective = changes.filter((change) => change.oldLength > 0 || change.bytes.length > 0);
  const deltas = new Map<Atom, number>();
  for (const { mdat, oldLength, bytes } of effective) {
    deltas.set(mdat, (deltas.get(mdat) ?? 0) + bytes.length - oldLength);
  }

  const headerEdits = [...deltas].flatMap(([mdat, delta]): ByteEdit[] => {
    const declared = view.readUInt32BE(mdat.offset);
    if (delta === 0 || declared === 0) {
      return [];
    }

    if (declared === 1) {
      const bytes = Buffer.alloc(8);
      bytes.writeBigUInt64BE(BigInt(mdat.size + delta), 0);
      return [{ offset: mdat.offset + BOX_HEADER_SIZE, oldLength: 8, bytes }];
    }

    if (mdat.size + delta > 0xffff_ffff) {
      throw createMmeError({
        code: "unsupported-feature",
        message: "cannot write MP4 chapters: the mdat atom would exceed 4 GiB",
      });
    }

    const bytes = Buffer.alloc(4);
    bytes.writeUInt32BE(mdat.size + delta, 0);
    return [{ offset: mdat.offset, oldLength: 4, bytes }];
  });

  return [
    ...headerEdits,
    ...effective.map(({ offset, oldLength, bytes }) => ({ offset, oldLength, bytes })),
  ];
};
