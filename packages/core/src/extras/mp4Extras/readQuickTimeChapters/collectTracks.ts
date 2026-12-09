import { Buffer } from "node:buffer";
import { findAtom } from "../../../formats/mp4/atom/findAtom.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { BOX_HEADER_SIZE, LARGE_BOX_HEADER_SIZE } from "../../../formats/mp4/constants.js";
import type { Mp4Track } from "./types.js";

/**
 * Most track IDs taken from one `chap` reference. Real files list one or two;
 * the cap keeps a huge `chap` atom from becoming a huge array.
 */
const MAX_CHAPTER_TRACK_REFS = 64;

/**
 * Collect what chapter handling needs from every `trak` directly under `moov`.
 *
 * A field whose atom is missing or too short is left out; nothing here fails.
 * All tracks are gathered up front so that a `chap` reference can be resolved
 * even when the track it points at comes earlier in the file.
 *
 * @param source - Whole-file bytes (where atom offsets point).
 * @param moov - The `moov` atom.
 * @returns One entry per `trak`, in file order.
 */
export const collectTracks = (source: Uint8Array, moov: Atom): Mp4Track[] => {
  const view = Buffer.from(source.buffer, source.byteOffset, source.byteLength);
  return (moov.children ?? [])
    .filter((atom) => atom.type === "trak")
    .map((trak) => {
      const children = trak.children ?? [];
      const trackId = readAfterTimes(view, findAtom(children, ["tkhd"]));
      const timescale = readAfterTimes(view, findAtom(children, ["mdia", "mdhd"]));
      const handlerType = readType({
        view,
        atom: findAtom(children, ["mdia", "hdlr"]),
        fieldOffset: 8,
      });
      const sampleEntryType = readType({
        view,
        atom: findAtom(children, ["mdia", "minf", "stbl", "stsd"]),
        fieldOffset: 12,
      });
      const stbl = findAtom(children, ["mdia", "minf", "stbl"]);
      return {
        trak,
        chapterTrackIds: readChapterTrackIds(view, findAtom(children, ["tref"])),
        ...(trackId === undefined ? {} : { trackId }),
        ...(timescale === undefined ? {} : { timescale }),
        ...(handlerType === undefined ? {} : { handlerType }),
        ...(sampleEntryType === undefined ? {} : { sampleEntryType }),
        ...(stbl === undefined ? {} : { stbl }),
      };
    });
};

/**
 * Read the u32 that follows the creation / modification times of a `tkhd`
 * (`track_ID`) or `mdhd` (`timescale`).
 *
 * Both are full boxes whose times are 32-bit in version 0 and 64-bit in
 * version 1, which puts the field at payload offset 12 or 20 — the same
 * branch `computeDurationMs` takes for `mvhd`.
 *
 * @param view - Buffer view over the whole source.
 * @param atom - The `tkhd` or `mdhd` atom, when present.
 * @returns The value, or `undefined` when the atom is missing or too short.
 */
const readAfterTimes = (view: Buffer, atom: Atom | undefined): number | undefined => {
  if (atom === undefined || atom.payloadSize < 1) {
    return undefined;
  }

  const fieldOffset = view.readUInt8(atom.payloadOffset) === 1 ? 20 : 12;
  return atom.payloadSize < fieldOffset + 4
    ? undefined
    : view.readUInt32BE(atom.payloadOffset + fieldOffset);
};

/** Arguments for {@link readType}. */
type ReadTypeArgs = {
  /** Buffer view over the whole source. */
  view: Buffer;
  /** Atom to read from, when present. */
  atom: Atom | undefined;
  /** Payload offset of the 4-character code. */
  fieldOffset: number;
};

/**
 * Read a 4-character code from an atom payload: the handler type of `hdlr`
 * (offset 8) or the type of the first sample entry of `stsd` (offset 12,
 * after version + flags, the entry count and the entry size).
 *
 * @returns The code, or `undefined` when the atom is missing or too short.
 */
const readType = ({ view, atom, fieldOffset }: ReadTypeArgs): string | undefined => {
  if (atom === undefined || atom.payloadSize < fieldOffset + 4) {
    return undefined;
  }

  const start = atom.payloadOffset + fieldOffset;
  return view.toString("latin1", start, start + 4);
};

/**
 * Read the track IDs of the first `chap` box inside a `tref` atom.
 *
 * `tref` is not parsed as a container by `parseAtomTree`, so its child boxes
 * are walked here, extended-size (`largesize`) boxes included. A malformed
 * child ends the walk instead of failing.
 *
 * @param view - Buffer view over the whole source.
 * @param tref - The `tref` atom, when present.
 * @returns The referenced track IDs; empty when there is no `chap`.
 */
const readChapterTrackIds = (view: Buffer, tref: Atom | undefined): number[] => {
  if (tref === undefined) {
    return [];
  }

  const end = tref.payloadOffset + tref.payloadSize;
  let pos = tref.payloadOffset;
  while (pos + BOX_HEADER_SIZE <= end) {
    const box = readBoxSize({ view, pos, end });
    if (box === undefined) {
      break;
    }

    if (view.toString("latin1", pos + 4, pos + 8) === "chap") {
      const idsOffset = pos + box.headerSize;
      const count = Math.min(Math.floor((box.size - box.headerSize) / 4), MAX_CHAPTER_TRACK_REFS);
      return Array.from({ length: count }, (_, index) => view.readUInt32BE(idsOffset + index * 4));
    }

    pos += box.size;
  }

  return [];
};

/** Arguments for {@link readBoxSize}. */
type ReadBoxSizeArgs = {
  /** Buffer view over the whole source. */
  view: Buffer;
  /** Offset of the box header; at least 8 bytes lie before `end`. */
  pos: number;
  /** End of the enclosing payload. */
  end: number;
};

/**
 * Read the size of a box and of its header, following the same three forms as
 * `parseAtomTree`: a 32-bit size, `1` for a 64-bit `largesize` after the type,
 * and `0` for a box that runs to the end of its parent.
 *
 * @returns The sizes, or `undefined` when the box is shorter than its header
 *   or runs past `end`.
 */
const readBoxSize = ({
  view,
  pos,
  end,
}: ReadBoxSizeArgs): { size: number; headerSize: number } | undefined => {
  const declared = view.readUInt32BE(pos);
  if (declared === 0) {
    return { size: end - pos, headerSize: BOX_HEADER_SIZE };
  }

  if (declared !== 1) {
    return declared < BOX_HEADER_SIZE || declared > end - pos
      ? undefined
      : { size: declared, headerSize: BOX_HEADER_SIZE };
  }

  if (pos + LARGE_BOX_HEADER_SIZE > end) {
    return undefined;
  }

  // Compared in bigint: a 64-bit size may not fit a number, `end - pos` does.
  const large = view.readBigUInt64BE(pos + BOX_HEADER_SIZE);
  return large < BigInt(LARGE_BOX_HEADER_SIZE) || large > BigInt(end - pos)
    ? undefined
    : { size: Number(large), headerSize: LARGE_BOX_HEADER_SIZE };
};
