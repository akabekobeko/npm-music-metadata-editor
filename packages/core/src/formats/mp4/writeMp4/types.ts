/**
 * One contiguous range of the original file and the bytes that take its place.
 *
 * `oldLength: 0` is an insertion at `offset`; empty `bytes` is a deletion.
 */
export type ByteEdit = {
  /** Offset of the range in the original file. */
  readonly offset: number;
  /** Length of the range in the original file. */
  readonly oldLength: number;
  /** Bytes written in its place. */
  readonly bytes: Uint8Array;
};
