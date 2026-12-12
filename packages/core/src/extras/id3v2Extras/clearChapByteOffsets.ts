import type { Id3v2Frame } from "../../tags/id3v2/types.js";

/** Bytes between the element ID terminator and the byte offsets: start and end time. */
const TIMES_LENGTH = 8;

/** Length of the start and end byte offsets together. */
const OFFSETS_LENGTH = 8;

/** Value of an offset byte that tells a player to use the time instead. */
const UNUSED = 0xff;

/**
 * Mark the byte offsets of a kept `CHAP` frame as unused.
 *
 * A `CHAP` frame may point at its chapter by byte offset from the start of
 * the file as well as by time. A rewrite moves the audio (the tag changes
 * size, or the ID3 chunk of a WAV / AIFF file moves), so an offset carried
 * over would send a player that prefers it to the wrong place. Setting both
 * offsets to `0xFFFFFFFF` makes players fall back to the times, which stay
 * valid. Everything else in the frame, sub-frames included, is kept.
 *
 * @param frame - A frame taken from the existing tag.
 * @returns `frame` itself when it is not a `CHAP`, is too short to hold the
 *   offsets, or already has both unused; otherwise a copy with them cleared.
 */
export const clearChapByteOffsets = (frame: Id3v2Frame): Id3v2Frame => {
  if (frame.id !== "CHAP") {
    return frame;
  }

  const idEnd = frame.data.indexOf(0x00);
  const start = idEnd + 1 + TIMES_LENGTH;
  const end = start + OFFSETS_LENGTH;
  if (idEnd === -1 || end > frame.data.length) {
    return frame;
  }

  if (frame.data.subarray(start, end).every((byte) => byte === UNUSED)) {
    return frame;
  }

  const data = frame.data.slice();
  data.fill(UNUSED, start, end);
  return { ...frame, data };
};
