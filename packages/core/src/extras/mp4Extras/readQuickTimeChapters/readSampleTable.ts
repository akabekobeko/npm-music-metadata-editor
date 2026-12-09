import { Buffer } from "node:buffer";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { MAX_QUICKTIME_CHAPTERS } from "../../chapter/constants.js";
import type { SampleTableResult } from "./types.js";

/** Bytes before the entries of `stts` / `stsc` / `stco` / `co64`: version + flags, entry count. */
const TABLE_HEAD_SIZE = 8;

/** Bytes before the entries of `stsz`: version + flags, uniform sample size, sample count. */
const STSZ_HEAD_SIZE = 12;

/**
 * Work out the duration, file offset and size of each sample of a track from
 * its sample table (`stbl`).
 *
 * - `stsz` gives the sample count and sizes (one uniform size, or one per sample).
 * - `stts` gives the durations as runs of `(sample count, duration)`.
 * - `stsc` maps samples to chunks as runs of `(first chunk, samples per chunk, …)`.
 * - `stco` (32-bit) or `co64` (64-bit) gives the absolute file offset of each chunk.
 *
 * None of the declared counts is trusted: a table that declares more entries
 * than its payload holds, that does not cover every sample, or that places a
 * sample outside the file makes the whole result a failure. So does a table
 * whose samples add up to more than the file, which only overlapping samples
 * can do. At most
 * {@link MAX_QUICKTIME_CHAPTERS} samples are returned; `declaredCount` tells
 * when the cap applied.
 *
 * @param source - Whole-file bytes (where atom offsets point).
 * @param stbl - The `stbl` atom of the track.
 * @returns The samples, or the reason the table cannot be used. Never throws.
 */
export const readSampleTable = (source: Uint8Array, stbl: Atom): SampleTableResult => {
  const find = (type: string): Atom | undefined =>
    (stbl.children ?? []).find((atom) => atom.type === type);
  const stts = find("stts");
  const stsc = find("stsc");
  const stsz = find("stsz");
  const chunkOffsets = find("stco") ?? find("co64");
  if (
    stts === undefined ||
    stsc === undefined ||
    stsz === undefined ||
    chunkOffsets === undefined
  ) {
    return { ok: false, reason: "stts, stsc, stsz or stco / co64 is missing" };
  }

  const view = Buffer.from(source.buffer, source.byteOffset, source.byteLength);
  const sizes = readSampleSizes(view, stsz);
  if (typeof sizes === "string") {
    return { ok: false, reason: sizes };
  }

  const durations = readDurations({ view, stts, sampleCount: sizes.sizes.length });
  if (typeof durations === "string") {
    return { ok: false, reason: durations };
  }

  const offsets = readSampleOffsets({ view, stsc, chunkOffsets, sizes: sizes.sizes });
  if (typeof offsets === "string") {
    return { ok: false, reason: offsets };
  }

  const samples = sizes.sizes.map((size, index) => ({
    offset: offsets[index] as number,
    size,
    durationTicks: durations[index] as number,
  }));
  const outside = samples.findIndex((sample) => sample.offset + sample.size > source.length);
  if (outside >= 0) {
    return { ok: false, reason: `sample ${outside + 1} lies outside the file` };
  }

  // Samples that do not overlap cannot add up to more than the file. Without
  // this, thousands of samples pointing at the same bytes would let a small
  // file expand into gigabytes of decoded text.
  const totalSize = samples.reduce((sum, sample) => sum + sample.size, 0);
  if (totalSize > source.length) {
    return { ok: false, reason: "the samples add up to more than the file" };
  }

  return { ok: true, samples, declaredCount: sizes.declaredCount };
};

/** Arguments for {@link readEntryCount}. */
type EntryCountArgs = {
  /** Buffer view over the whole source. */
  view: Buffer;
  /** The `stts` / `stsc` / `stco` / `co64` atom. */
  atom: Atom;
  /** Size of one entry in bytes. */
  entrySize: number;
};

/**
 * Number of entries a table declares, checked against what its payload holds.
 *
 * @returns The entry count, or a failure reason when the payload is too small for it.
 */
const readEntryCount = ({ view, atom, entrySize }: EntryCountArgs): number | string => {
  if (atom.payloadSize < TABLE_HEAD_SIZE) {
    return `${atom.type} is too short`;
  }

  const count = view.readUInt32BE(atom.payloadOffset + 4);
  return count * entrySize > atom.payloadSize - TABLE_HEAD_SIZE
    ? `${atom.type} declares more entries than it holds`
    : count;
};

/**
 * Read the sample sizes from `stsz`, up to {@link MAX_QUICKTIME_CHAPTERS}.
 *
 * @param view - Buffer view over the whole source.
 * @param stsz - The `stsz` atom.
 * @returns The sizes plus the declared sample count, or a failure reason.
 */
const readSampleSizes = (
  view: Buffer,
  stsz: Atom,
): { sizes: number[]; declaredCount: number } | string => {
  if (stsz.payloadSize < STSZ_HEAD_SIZE) {
    return "stsz is too short";
  }

  const uniformSize = view.readUInt32BE(stsz.payloadOffset + 4);
  const declaredCount = view.readUInt32BE(stsz.payloadOffset + 8);
  const count = Math.min(declaredCount, MAX_QUICKTIME_CHAPTERS);
  if (uniformSize !== 0) {
    return { sizes: new Array<number>(count).fill(uniformSize), declaredCount };
  }

  if (declaredCount * 4 > stsz.payloadSize - STSZ_HEAD_SIZE) {
    return "stsz declares more entries than it holds";
  }

  const entriesOffset = stsz.payloadOffset + STSZ_HEAD_SIZE;
  return {
    sizes: Array.from({ length: count }, (_, index) =>
      view.readUInt32BE(entriesOffset + index * 4),
    ),
    declaredCount,
  };
};

/** Arguments for {@link readDurations}. */
type DurationArgs = {
  /** Buffer view over the whole source. */
  view: Buffer;
  /** The `stts` atom. */
  stts: Atom;
  /** Number of samples to cover. */
  sampleCount: number;
};

/**
 * Expand the `(sample count, duration)` runs of `stts` into one duration per
 * sample. The expansion stops at `sampleCount`, so a run declaring billions
 * of samples costs nothing.
 *
 * @returns `sampleCount` durations in ticks, or a failure reason.
 */
const readDurations = ({ view, stts, sampleCount }: DurationArgs): number[] | string => {
  const entryCount = readEntryCount({ view, atom: stts, entrySize: 8 });
  if (typeof entryCount === "string") {
    return entryCount;
  }

  const durations: number[] = [];
  const entriesOffset = stts.payloadOffset + TABLE_HEAD_SIZE;
  for (let entry = 0; entry < entryCount && durations.length < sampleCount; entry += 1) {
    const runLength = view.readUInt32BE(entriesOffset + entry * 8);
    const duration = view.readUInt32BE(entriesOffset + entry * 8 + 4);
    const take = Math.min(runLength, sampleCount - durations.length);
    for (let index = 0; index < take; index += 1) {
      durations.push(duration);
    }
  }

  return durations.length < sampleCount
    ? "stts covers fewer samples than stsz declares"
    : durations;
};

/** Arguments for {@link readSampleOffsets}. */
type OffsetArgs = {
  /** Buffer view over the whole source. */
  view: Buffer;
  /** The `stsc` atom. */
  stsc: Atom;
  /** The `stco` or `co64` atom. */
  chunkOffsets: Atom;
  /** Size of each sample, in decoding order. */
  sizes: readonly number[];
};

/**
 * Place each sample in the file: walk the chunks, take as many samples per
 * chunk as the applicable `stsc` run says, and add up the sample sizes from
 * the chunk's offset.
 *
 * @returns One absolute offset per sample, or a failure reason.
 */
const readSampleOffsets = ({ view, stsc, chunkOffsets, sizes }: OffsetArgs): number[] | string => {
  const runCount = readEntryCount({ view, atom: stsc, entrySize: 12 });
  if (typeof runCount === "string") {
    return runCount;
  }

  const wide = chunkOffsets.type === "co64";
  const chunkCount = readEntryCount({ view, atom: chunkOffsets, entrySize: wide ? 8 : 4 });
  if (typeof chunkCount === "string") {
    return chunkCount;
  }

  const runsOffset = stsc.payloadOffset + TABLE_HEAD_SIZE;
  const chunksOffset = chunkOffsets.payloadOffset + TABLE_HEAD_SIZE;
  const offsets: number[] = [];
  // Index of the `stsc` run that applies to the current chunk; -1 before the first.
  let run = -1;
  for (let chunk = 1; chunk <= chunkCount && offsets.length < sizes.length; chunk += 1) {
    while (run + 1 < runCount && view.readUInt32BE(runsOffset + (run + 1) * 12) <= chunk) {
      run += 1;
    }

    if (run < 0) {
      return "stsc does not cover the first chunk";
    }

    const samplesPerChunk = view.readUInt32BE(runsOffset + run * 12 + 4);
    // A co64 offset beyond 2^53 loses precision but stays far past the end
    // of any file, so the range check in the caller still rejects it.
    let offset = wide
      ? Number(view.readBigUInt64BE(chunksOffset + (chunk - 1) * 8))
      : view.readUInt32BE(chunksOffset + (chunk - 1) * 4);
    for (let index = 0; index < samplesPerChunk && offsets.length < sizes.length; index += 1) {
      offsets.push(offset);
      offset += sizes[offsets.length - 1] as number;
    }
  }

  return offsets.length < sizes.length
    ? "the chunks hold fewer samples than stsz declares"
    : offsets;
};
