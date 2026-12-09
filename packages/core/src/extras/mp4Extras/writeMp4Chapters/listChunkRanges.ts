import { Buffer } from "node:buffer";
import type { Atom } from "../../../formats/mp4/atom/types.js";

/** Bytes before the entries of `stsc` / `stco` / `co64`: version + flags, entry count. */
const TABLE_HEAD_SIZE = 8;

/** Bytes before the entries of `stsz`: version + flags, uniform sample size, sample count. */
const STSZ_HEAD_SIZE = 12;

/** The bytes one chunk of a track occupies. */
export type ChunkRange = {
  /** Absolute offset of the chunk. */
  readonly offset: number;
  /** Total size of its samples; 0 when the sizes cannot be worked out. */
  readonly size: number;
};

/**
 * List where every chunk of a track lies, from its sample table.
 *
 * Unlike `readSampleTable` this is not capped and does not judge the table:
 * it serves to tell which bytes a track that stays in the file lays claim to,
 * so that a chapter rewrite does not remove or split them. Whatever part of
 * the table cannot be read makes the claim smaller, never an error: without
 * usable `stsc` / `stsz` every chunk is reported with size 0, and without a
 * usable `stco` / `co64` there are no chunks.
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
  const sizes = chunkSizes({ view, stsc: find("stsc"), stsz: find("stsz"), chunkCount });
  return offsets.map((offset, index) => ({ offset, size: sizes?.[index] ?? 0 }));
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

/** Arguments for {@link chunkSizes}. */
type ChunkSizeArgs = {
  /** Buffer view over the whole source. */
  view: Buffer;
  /** The `stsc` atom, when the track has one. */
  stsc: Atom | undefined;
  /** The `stsz` atom, when the track has one. */
  stsz: Atom | undefined;
  /** Number of chunks to size. */
  chunkCount: number;
};

/**
 * Add up the sample sizes of each chunk.
 *
 * The work is bounded by the number of chunks and of samples the tables
 * really hold; a run declaring billions of samples per chunk stops at the
 * last sample.
 *
 * @returns One size per chunk, or `undefined` when `stsc` or `stsz` is missing or cut short.
 */
const chunkSizes = ({ view, stsc, stsz, chunkCount }: ChunkSizeArgs): number[] | undefined => {
  const runCount = stsc === undefined ? undefined : entryCount({ view, atom: stsc, entrySize: 12 });
  if (
    stsc === undefined ||
    stsz === undefined ||
    runCount === undefined ||
    stsz.payloadSize < STSZ_HEAD_SIZE
  ) {
    return undefined;
  }

  const uniformSize = view.readUInt32BE(stsz.payloadOffset + 4);
  const sampleCount = view.readUInt32BE(stsz.payloadOffset + 8);
  if (uniformSize === 0 && sampleCount * 4 > stsz.payloadSize - STSZ_HEAD_SIZE) {
    return undefined;
  }

  const runs = stsc.payloadOffset + TABLE_HEAD_SIZE;
  const sizeEntries = stsz.payloadOffset + STSZ_HEAD_SIZE;
  const sizes: number[] = [];
  // Index of the `stsc` run that applies to the current chunk; -1 before the first.
  let run = -1;
  let sample = 0;
  for (let chunk = 1; chunk <= chunkCount; chunk += 1) {
    while (run + 1 < runCount && view.readUInt32BE(runs + (run + 1) * 12) <= chunk) {
      run += 1;
    }

    const perChunk = run < 0 ? 0 : view.readUInt32BE(runs + run * 12 + 4);
    const take = Math.min(perChunk, sampleCount - sample);
    let size = uniformSize * take;
    for (let index = 0; uniformSize === 0 && index < take; index += 1) {
      size += view.readUInt32BE(sizeEntries + (sample + index) * 4);
    }

    sizes.push(size);
    sample += take;
  }

  return sizes;
};
