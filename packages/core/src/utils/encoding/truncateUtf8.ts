import { Buffer } from "node:buffer";

/**
 * Encode a string as UTF-8 and cut it to at most `maxBytes` bytes without
 * splitting a character.
 *
 * A cut that lands on a continuation byte (`10xxxxxx`) moves back to the
 * start of that character, so the result always decodes cleanly. Characters
 * are code points: a multi-code-point sequence such as an emoji with a
 * modifier can still lose its tail.
 *
 * @param text - Text to encode.
 * @param maxBytes - Largest allowed length of the result, in bytes.
 * @returns The UTF-8 bytes, shortened when `text` does not fit.
 */
export const truncateUtf8 = (text: string, maxBytes: number): Uint8Array => {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= maxBytes) {
    return new Uint8Array(bytes);
  }

  let end = Math.max(maxBytes, 0);
  while (end > 0 && ((bytes[end] as number) & 0xc0) === 0x80) {
    end -= 1;
  }

  return new Uint8Array(bytes.subarray(0, end));
};
