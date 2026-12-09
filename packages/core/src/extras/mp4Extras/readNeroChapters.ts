import { Buffer } from "node:buffer";
import { findAtom } from "../../formats/mp4/atom/findAtom.js";
import type { Atom } from "../../formats/mp4/atom/types.js";
import type { Warning } from "../../types.js";
import { MP4_CHAPTER_MALFORMED_WARNING_CODE } from "./constants.js";
import type { Mp4ChapterEntry, Mp4ChapterReadResult } from "./types.js";

/** Bytes of one chapter before its title: start time (8) + title length (1). */
const ENTRY_HEAD_SIZE = 9;

/** Nero start times count 100 ns units; this many make one millisecond. */
const UNITS_PER_MS = 10_000n;

/**
 * Read Nero chapters from `moov.udta.chpl`.
 *
 * Payload layout (big endian), following FFmpeg's `mov_read_chpl`:
 * - `0`      u8  — version
 * - `1..3`   u24 — flags
 * - `4..7`   u32 — unknown; **present only when version is not 0**
 * - next     u8  — chapter count (so at most 255)
 * - per chapter: u64 start time (100 ns units), u8 title length, UTF-8 title
 *
 * Only the `udta` directly under `moov` is consulted. Every chapter is kept
 * whatever its start time; ordering, `endMs` and `id` are settled by
 * `selectMp4Chapters`.
 *
 * @param source - Whole-file bytes (where atom offsets point).
 * @param tree - Parsed top-level atoms from `parseAtomTree`.
 * @returns The chapters read plus a warning when the atom ends early. `found`
 *   is false when the atom is missing or not even its first chapter could be
 *   read. Never throws.
 */
export const readNeroChapters = (
  source: Uint8Array,
  tree: readonly Atom[],
): Mp4ChapterReadResult => {
  const chpl = findAtom(tree, ["moov", "udta", "chpl"]);
  if (chpl === undefined) {
    return { found: false, chapters: [], warnings: [] };
  }

  const view = Buffer.from(source.buffer, source.byteOffset, source.byteLength);
  const end = chpl.payloadOffset + chpl.payloadSize;
  // A zero-length payload falls through to the count check below.
  const version = chpl.payloadSize > 0 ? view.readUInt8(chpl.payloadOffset) : 0;
  let pos = chpl.payloadOffset + (version === 0 ? 4 : 8);
  if (pos >= end) {
    return {
      found: false,
      chapters: [],
      warnings: [malformed("Nero chapters (chpl): skipped, the atom is too short")],
    };
  }

  const count = view.readUInt8(pos);
  pos += 1;

  const chapters: Mp4ChapterEntry[] = [];
  const warnings: Warning[] = [];
  for (let index = 0; index < count; index += 1) {
    const titleLength = end - pos < ENTRY_HEAD_SIZE ? undefined : view.readUInt8(pos + 8);
    if (titleLength === undefined || titleLength > end - pos - ENTRY_HEAD_SIZE) {
      warnings.push(
        malformed(
          `Nero chapters (chpl): read ${index} of ${count}, chapter ${index + 1} runs past the atom`,
        ),
      );
      break;
    }

    const start = view.readBigUInt64BE(pos);
    pos += ENTRY_HEAD_SIZE;
    chapters.push({
      // Rounded in bigint: a u64 does not fit a number, the millisecond value does.
      startMs: Number((start + UNITS_PER_MS / 2n) / UNITS_PER_MS),
      title: view.toString("utf8", pos, pos + titleLength),
    });
    pos += titleLength;
  }

  // A chpl that declares chapters but yields none was not read: reporting it
  // as found would have it compared against QuickTime as an empty list.
  return { found: count === 0 || chapters.length > 0, chapters, warnings };
};

/**
 * Build the warning for a broken `chpl` atom.
 *
 * @param message - What was skipped or cut short.
 * @returns The warning.
 */
const malformed = (message: string): Warning => ({
  severity: "warn",
  code: MP4_CHAPTER_MALFORMED_WARNING_CODE,
  message,
});
