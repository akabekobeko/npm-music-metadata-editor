/**
 * One contiguous range of the original file that a rewrite replaces.
 *
 * `oldLength: 0` is an insertion at `offset`; `newLength: 0` is a deletion.
 */
export type ByteChange = {
  /** Offset of the range in the original file. */
  readonly offset: number;
  /** Length of the range in the original file. */
  readonly oldLength: number;
  /** Length of what takes its place. */
  readonly newLength: number;
};
