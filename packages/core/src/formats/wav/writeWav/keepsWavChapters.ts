import { matchesId3v2Chapters } from "../../../extras/id3v2Extras/matchesId3v2Chapters.js";
import { parseId3v2 } from "../../../tags/id3v2/parseId3v2/parseId3v2.js";
import type { ChapterInfo } from "../../../types.js";
import { parseChunks } from "../../iff/parseChunks/parseChunks.js";
import { WAV_CHUNK_ID3, WAV_HEADER_SIZE } from "../constants.js";
import { detectWavSignature } from "../detectWav.js";

/**
 * Tell whether `writeWav` would keep the `CHAP` / `CTOC` frames of the file
 * when handed `chapters`: whether they are the ones its `id3 ` chunk already
 * reads as.
 *
 * Mirrors the writer: the last `id3 ` chunk wins, and the test is the one
 * `buildId3Chunk` applies (`matchesId3v2Chapters`).
 *
 * @param input - Original file bytes.
 * @param chapters - Chapters handed to the writer.
 * @returns `true` when the writer leaves the existing chapters untouched.
 */
export const keepsWavChapters = (input: Uint8Array, chapters: readonly ChapterInfo[]): boolean => {
  if (!detectWavSignature(input)) {
    return false;
  }

  const body = input.subarray(WAV_HEADER_SIZE);
  const chunk = parseChunks({ buffer: body, endianness: "little" }).findLast(
    ({ id }) => id === WAV_CHUNK_ID3,
  );
  const tag =
    chunk === undefined
      ? undefined
      : parseId3v2(body.subarray(chunk.payloadOffset, chunk.payloadOffset + chunk.payloadSize));
  return matchesId3v2Chapters({ tag, chapters });
};
