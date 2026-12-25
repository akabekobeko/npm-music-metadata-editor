import { Buffer } from "node:buffer";

/** Arguments for {@link invertChapter}. */
type Args = {
  /** File bytes holding an ID3v2 `CHAP` frame for `id`. Not mutated. */
  readonly bytes: Uint8Array;
  /** Element ID of the chapter to change. */
  readonly id: string;
  /** Start time the chapter currently has, which becomes its end time. */
  readonly startMs: number;
  /** End time the chapter currently has, which becomes its start time. */
  readonly endMs: number;
};

/**
 * Swap the start and end time of one ID3v2 `CHAP` frame in place, giving a
 * chapter that ends before it starts.
 *
 * The public API refuses to write such a chapter, so tests that need a file
 * holding one write a valid chapter first and patch it with this.
 *
 * @returns A copy of `bytes` with the two times swapped.
 * @throws When no `CHAP` body for `id` with these times is found.
 */
export const invertChapter = ({ bytes, id, startMs, endMs }: Args): Uint8Array => {
  const times = Buffer.alloc(8);
  times.writeUInt32BE(startMs, 0);
  times.writeUInt32BE(endMs, 4);
  const out = Buffer.from(bytes);
  const offset = out.indexOf(Buffer.concat([Buffer.from(`${id}\0`, "latin1"), times]));
  if (offset === -1) {
    throw new Error(`invertChapter: no CHAP "${id}" with ${startMs} - ${endMs} ms`);
  }

  out.writeUInt32BE(endMs, offset + id.length + 1);
  out.writeUInt32BE(startMs, offset + id.length + 5);
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
};
