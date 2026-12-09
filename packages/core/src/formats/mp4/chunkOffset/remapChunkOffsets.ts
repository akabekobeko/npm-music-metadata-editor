import { Buffer } from "node:buffer";
import { findAllAtoms } from "../atom/findAllAtoms.js";
import { parseRange } from "../atom/parseAtomTree/parseRange.js";
import { rewriteChunkOffsetAtom } from "./rewriteChunkOffsetAtom.js";

/**
 * Remap every chunk offset (`stco` / `co64`) found in a run of atoms, such as
 * one `trak`.
 *
 * @param bytes - One or more complete atoms.
 * @param remap - Function that maps each original offset to its new offset.
 * @returns `bytes` itself when it holds no chunk offset table, otherwise a
 *   copy with the tables rewritten. The length never changes.
 */
export const remapChunkOffsets = (
  bytes: Uint8Array,
  remap: (oldOffset: number) => number,
): Uint8Array => {
  const atoms = parseRange({ source: bytes, start: 0, end: bytes.length });
  const tables = [...findAllAtoms(atoms, "stco"), ...findAllAtoms(atoms, "co64")];
  if (tables.length === 0) {
    return bytes;
  }

  const out = Buffer.from(bytes);
  for (const atom of tables) {
    Buffer.from(rewriteChunkOffsetAtom({ source: bytes, atom, remap })).copy(out, atom.offset);
  }

  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
};
