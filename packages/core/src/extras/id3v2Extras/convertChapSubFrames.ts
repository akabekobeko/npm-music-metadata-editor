import { buildFrame } from "../../tags/id3v2/buildId3v2/buildFrame.js";
import { parseFrame } from "../../tags/id3v2/parseId3v2/parseFrame/parseFrame.js";
import type { Id3v2Frame, Id3v2MajorVersion } from "../../tags/id3v2/types.js";

/** Length of the fields between the element ID of a `CHAP` and its sub-frames: times and byte offsets. */
const CHAP_FIXED_LENGTH = 16;

/** Arguments for {@link convertChapSubFrames}. */
type Args = {
  /** A frame taken from the existing tag. */
  readonly frame: Id3v2Frame;
  /** Major version of the tag the frame was read from. */
  readonly from: Id3v2MajorVersion;
  /** Major version the tag is about to be written as. */
  readonly to: 3 | 4;
};

/**
 * Re-encode the sub-frames of a kept `CHAP` / `CTOC` frame for the version
 * the tag is written as.
 *
 * The frames embedded in a `CHAP` / `CTOC` (title, URL, picture) carry their
 * own headers, and the size in such a header is a plain integer in v2.3 but
 * synchsafe in v2.4. A kept frame goes back byte for byte, so writing the tag
 * as another version would leave every sub-frame of 128 bytes or more with a
 * size the reader takes for a different number, and the title or picture
 * would no longer read. Each sub-frame is therefore parsed as `from` and
 * built again as `to`. Its body is the decoded one (unsynchronisation and the
 * data length indicator of v2.4 removed) and its flags are cleared, as for
 * every other frame the writer keeps.
 *
 * The fields before the sub-frames (element ID, times, child element IDs)
 * are the same in both versions and stay as they are, so a nested table of
 * contents and any number of chapters survive. Bytes after the last
 * sub-frame that parses (padding, or data the reader cannot interpret, such
 * as a v2.4 sub-frame whose size is not synchsafe) are kept unchanged.
 *
 * @returns `frame` itself when it is not a `CHAP` / `CTOC`, the version does
 *   not change, it was read from a v2.2 tag (which has no such frames), or it
 *   is too short to hold sub-frames; otherwise a copy with them re-encoded.
 */
export const convertChapSubFrames = ({ frame, from, to }: Args): Id3v2Frame => {
  if ((frame.id !== "CHAP" && frame.id !== "CTOC") || from === to || from === 2) {
    return frame;
  }

  const start = frame.id === "CHAP" ? findChapSubFrames(frame.data) : findCtocSubFrames(frame.data);
  if (start === undefined || start >= frame.data.length) {
    return frame;
  }

  const parts: Uint8Array[] = [frame.data.subarray(0, start)];
  let cursor = start;
  while (
    cursor < frame.data.length &&
    hasReadableSize({ body: frame.data, offset: cursor, from })
  ) {
    const result = parseFrame({ body: frame.data, offset: cursor, majorVersion: from });
    if (result.kind !== "frame") {
      break;
    }

    parts.push(buildFrame({ frame: result.frame, majorVersion: to }));
    cursor += result.consumed;
  }

  parts.push(frame.data.subarray(cursor));
  const data = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    data.set(part, offset);
    offset += part.length;
  }

  return { ...frame, data };
};

/** Arguments for {@link hasReadableSize}. */
type SizeArgs = {
  /** `CHAP` / `CTOC` body bytes. */
  readonly body: Uint8Array;
  /** Offset of a sub-frame header within `body`. */
  readonly offset: number;
  /** Major version the sub-frame is parsed as. */
  readonly from: Id3v2MajorVersion;
};

/**
 * Tell whether the size of a sub-frame header can be decoded.
 *
 * `parseFrame` throws on a v2.4 size with the high bit of a byte set (not
 * synchsafe; some tools write a plain integer there) instead of reporting an
 * error, which would fail the whole save over a sub-frame that is only
 * carried along.
 *
 * @returns `false` when the header is a v2.4 one whose size is not synchsafe.
 */
const hasReadableSize = ({ body, offset, from }: SizeArgs): boolean =>
  from !== 4 ||
  offset + 8 > body.length ||
  body.subarray(offset + 4, offset + 8).every((byte) => (byte & 0x80) === 0);

/**
 * Locate the sub-frames of a `CHAP` body.
 *
 * @param body - Frame body bytes.
 * @returns Offset of the first sub-frame, or `undefined` when the body is malformed.
 */
const findChapSubFrames = (body: Uint8Array): number | undefined => {
  const idEnd = body.indexOf(0x00);
  return idEnd === -1 ? undefined : idEnd + 1 + CHAP_FIXED_LENGTH;
};

/**
 * Locate the sub-frames of a `CTOC` body, which follow the child element IDs.
 *
 * @param body - Frame body bytes.
 * @returns Offset of the first sub-frame, or `undefined` when the body is malformed.
 */
const findCtocSubFrames = (body: Uint8Array): number | undefined => {
  const idEnd = body.indexOf(0x00);
  if (idEnd === -1 || idEnd + 3 > body.length) {
    return undefined;
  }

  const entryCount = body[idEnd + 2] as number;
  let cursor = idEnd + 3;
  for (let i = 0; i < entryCount; i++) {
    const term = body.indexOf(0x00, cursor);
    if (term === -1) {
      return undefined;
    }

    cursor = term + 1;
  }

  return cursor;
};
