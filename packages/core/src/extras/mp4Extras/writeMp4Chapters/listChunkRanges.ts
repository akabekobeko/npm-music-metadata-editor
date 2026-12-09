import { Buffer } from "node:buffer";
import type { Atom } from "../../../formats/mp4/atom/types.js";

/** Bytes before the entries of `stsc` / `stco` / `co64`: version + flags, entry count. */
const TABLE_HEAD_SIZE = 8;

/** Bytes before the entries of `stsz` / `stz2`: version + flags, size field, sample count. */
const STSZ_HEAD_SIZE = 12;

/** The bytes one chunk of a track occupies. */
export type ChunkRange = {
  /** Absolute offset of the chunk. */
  readonly offset: number;
  /** Total size of its samples; absent when the sizes cannot be worked out. */
  readonly size?: number;
};

/**
 * List where every chunk of a track lies, from its sample table.
 *
 * Unlike `readSampleTable` this is not capped and does not judge the table:
 * it serves to tell which bytes a track that stays in the file lays claim to,
 * so that a chapter rewrite does not remove or split them. Whatever part of
 * the table cannot be read is never an error: without usable `stsc` and
 * `stsz` / `stz2` the chunks are reported without a size, which the caller
 * must take as "unknown, possibly large"; without a usable `stco` / `co64`
 * there are no chunks.
 *
 * @param source - Whole-file bytes (where atom offsets point).
 * @param stbl - The `stbl` atom of the track.
 * @returns One range per chunk, in table order. Never throws.
 */
export const listChunkRanges = (source: Uint8Array, stbl: Atom): ChunkRange[] => {
  const find = (type: string): Atom | undefined =>
    (stbl.children ?? []).find((atom) => atom.type === type);
  const view = Buffer.from(source.buffer, source.byteOffset, source.byteLength);
  const table = find("stco") ?? find("co64");
  const wide = table?.type === "co64";
  const chunkCount =
    table === undefined ? undefined : entryCount({ view, atom: table, entrySize: wide ? 8 : 4 });
  if (table === undefined || chunkCount === undefined) {
    return [];
  }

  const entries = table.payloadOffset + TABLE_HEAD_SIZE;
  const offsets = Array.from({ length: chunkCount }, (_, index) =>
    wide
      ? Number(view.readBigUInt64BE(entries + index * 8))
      : view.readUInt32BE(entries + index * 4),
  );
  const sampleSize = readSampleSizes(view, find("stsz") ?? find("stz2"));
  const sizes =
    sampleSize === undefined
      ? undefined
      : chunkSizes({ view, stsc: find("stsc"), sampleSize, chunkCount });
  return offsets.map((offset, index) => {
    const size = sizes?.[index];
    return size === undefined ? { offset } : { offset, size };
  });
};

/** Arguments for {@link entryCount}. */
type EntryCountArgs = {
  /** Buffer view over the whole source. */
  view: Buffer;
  /** The `stsc` / `stco` / `co64` atom. */
  atom: Atom;
  /** Size of one entry in bytes. */
  entrySize: number;
};

/**
 * Number of entries a table declares, when its payload really holds that many.
 *
 * @returns The entry count, or `undefined` when the table is too short for it.
 */
const entryCount = ({ view, atom, entrySize }: EntryCountArgs): number | undefined => {
  if (atom.payloadSize < TABLE_HEAD_SIZE) {
    return undefined;
  }

  const count = view.readUInt32BE(atom.payloadOffset + 4);
  return count * entrySize > atom.payloadSize - TABLE_HEAD_SIZE ? undefined : count;
};

/** Sample sizes of a track: how many samples there are and how to get the size of one. */
type SampleSizes = {
  /** Number of samples. */
  count: number;
  /** One size for every sample, when the table uses that form. */
  uniform?: number;
  /** Size of the sample at a 0-based index, when sizes are listed one by one. */
  at: (index: number) => number;
};

/**
 * Read the sample sizes from `stsz`, or from the compact `stz2` (entries of
 * 4, 8 or 16 bits).
 *
 * @param view - Buffer view over the whole source.
 * @param atom - The `stsz` or `stz2` atom, when the track has one.
 * @returns The sizes, or `undefined` when the table is missing, cut short or of an unknown form.
 */
const readSampleSizes = (view: Buffer, atom: Atom | undefined): SampleSizes | undefined => {
  if (atom === undefined || atom.payloadSize < STSZ_HEAD_SIZE) {
    return undefined;
  }

  // Both forms: version + flags, one 32-bit field, sample count.
  const field = view.readUInt32BE(atom.payloadOffset + 4);
  const count = view.readUInt32BE(atom.payloadOffset + 8);
  const entries = atom.payloadOffset + STSZ_HEAD_SIZE;
  const room = atom.payloadSize - STSZ_HEAD_SIZE;
  if (atom.type === "stsz") {
    if (field !== 0) {
      return { count, uniform: field, at: () => field };
    }

    return count * 4 > room
      ? undefined
      : { count, at: (index) => view.readUInt32BE(entries + index * 4) };
  }

  // stz2: the low byte of the field is the entry width in bits.
  const bits = field & 0xff;
  if ((bits !== 4 && bits !== 8 && bits !== 16) || Math.ceil((count * bits) / 8) > room) {
    return undefined;
  }

  if (bits === 16) {
    return { count, at: (index) => view.readUInt16BE(entries + index * 2) };
  }

  if (bits === 8) {
    return { count, at: (index) => view.readUInt8(entries + index) };
  }

  // Two entries per byte, the first in the high nibble.
  return {
    count,
    at: (index) => {
      const byte = view.readUInt8(entries + (index >> 1));
      return index % 2 === 0 ? byte >> 4 : byte & 0x0f;
    },
  };
};

/** Arguments for {@link chunkSizes}. */
type ChunkSizeArgs = {
  /** Buffer view over the whole source. */
  view: Buffer;
  /** The `stsc` atom, when the track has one. */
  stsc: Atom | undefined;
  /** Sample sizes of the track. */
  sampleSize: SampleSizes;
  /** Number of chunks to size. */
  chunkCount: number;
};

/**
 * Add up the sample sizes of each chunk.
 *
 * The work is bounded by the number of chunks and of samples the tables
 * really hold; a run declaring billions of samples per chunk stops at the
 * last sample. A chunk past the last sample holds nothing and has size 0; a
 * chunk in front of the first `stsc` run has no known size, unless the track
 * has no samples at all.
 *
 * @returns One size per chunk (`undefined` where unknown), or `undefined` when `stsc` is missing or cut short.
 */
const chunkSizes = ({
  view,
  stsc,
  sampleSize,
  chunkCount,
}: ChunkSizeArgs): Array<number | undefined> | undefined => {
  const runCount = stsc === undefined ? undefined : entryCount({ view, atom: stsc, entrySize: 12 });
  if (stsc === undefined || runCount === undefined) {
    return undefined;
  }

  const runs = stsc.payloadOffset + TABLE_HEAD_SIZE;
  const sizes: Array<number | undefined> = [];
  // Index of the `stsc` run that applies to the current chunk; -1 before the first.
  let run = -1;
  let sample = 0;
  for (let chunk = 1; chunk <= chunkCount; chunk += 1) {
    while (run + 1 < runCount && view.readUInt32BE(runs + (run + 1) * 12) <= chunk) {
      run += 1;
    }

    if (run < 0) {
      // No run says how many samples this chunk holds. With no sample left
      // to hold it is empty all the same.
      sizes.push(sampleSize.count === sample ? 0 : undefined);
      continue;
    }

    const take = Math.min(view.readUInt32BE(runs + run * 12 + 4), sampleSize.count - sample);
    let size = (sampleSize.uniform ?? 0) * take;
    for (let index = 0; sampleSize.uniform === undefined && index < take; index += 1) {
      size += sampleSize.at(sample + index);
    }

    sizes.push(size);
    sample += take;
  }

  return sizes;
};
