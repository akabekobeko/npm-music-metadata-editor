import { Buffer } from "node:buffer";
import { clearChapByteOffsets } from "../../../extras/id3v2Extras/clearChapByteOffsets.js";
import { convertChapSubFrames } from "../../../extras/id3v2Extras/convertChapSubFrames.js";
import { matchesId3v2Chapters } from "../../../extras/id3v2Extras/matchesId3v2Chapters.js";
import {
  EXTRA_FRAME_IDS,
  synthesizeExtraFrames,
} from "../../../extras/id3v2Extras/synthesizeExtraFrames.js";
import { readApeTag } from "../../../tags/ape/readApeTag/readApeTag.js";
import { tagDataToApeTag } from "../../../tags/ape/tagDataToApeTag/tagDataToApeTag.js";
import { writeApeTag } from "../../../tags/ape/writeApeTag/writeApeTag.js";
import { readId3v1 } from "../../../tags/id3v1/readId3v1/readId3v1.js";
import { writeId3v1 } from "../../../tags/id3v1/writeId3v1/writeId3v1.js";
import { parseId3v2 } from "../../../tags/id3v2/parseId3v2/parseId3v2.js";
import { KNOWN_FRAME_IDS } from "../../../tags/id3v2/writeId3v2/knownFrameIds.js";
import { writeId3v2 } from "../../../tags/id3v2/writeId3v2/writeId3v2.js";
import type { WriteOptions } from "../../../types.js";
import { findMp3AudioEnd } from "../readMp3/findMp3AudioEnd.js";
import { findMp3AudioStart } from "../readMp3/findMp3AudioStart.js";
import { buildId3v1FromTag } from "./buildId3v1FromTag.js";
import type { Mp3WriteOptions } from "./types.js";

/**
 * Rewrite an MP3 file with new metadata.
 *
 * Strategy:
 * 1. Locate the audio payload (between the existing ID3v2 head and any
 *    trailing APE / ID3v1 tag).
 * 2. Build a fresh ID3v2 tag from `tag`, preserving any unknown frames from
 *    the existing tag so frames the writer doesn't synthesize itself still
 *    round-trip. Chapters equal to what the tag already reads as count as
 *    not supplied, so the existing `CHAP` / `CTOC` frames are preserved too.
 *    When the tag is written as another version, the sub-frames of a
 *    preserved `CHAP` / `CTOC` are re-encoded for it.
 * 3. When the source carried an APE Tag, refresh it from `tag` (keeping
 *    custom items intact) so the same fields land on every flavour. When it
 *    did not, no APE Tag is emitted.
 * 4. Concatenate `[new ID3v2][audio][optional new APE][optional new ID3v1]`.
 *
 * @param input - Original MP3 bytes.
 * @param options - {@link WriteOptions} (with optional MP3-specific extras).
 * @returns Rebuilt file bytes ready to persist.
 */
export const writeMp3 = async (input: Uint8Array, options: WriteOptions): Promise<Uint8Array> => {
  const mp3Options = options as WriteOptions & Mp3WriteOptions;
  const audioStart = findMp3AudioStart(input);
  const audioEnd = findMp3AudioEnd(input);
  const audio = input.subarray(audioStart, audioEnd);

  const existing = parseId3v2(input);
  const knownFrameIds = new Set(KNOWN_FRAME_IDS);
  const majorVersion = mp3Options.id3v2MajorVersion ?? 3;
  // Chapters the tag already reads as are left alone: a loaded track hands
  // them back on every save, and a rewrite would flatten a nested `CTOC`.
  const chapters =
    options.chapters === undefined ||
    matchesId3v2Chapters({ tag: existing, chapters: options.chapters })
      ? undefined
      : options.chapters;
  const overriddenFrameIds = pickOverriddenExtraFrames({ ...options, chapters });
  const preserved =
    existing === undefined
      ? []
      : existing.frames
          .filter(
            (frame) =>
              !knownFrameIds.has(frame.id) &&
              frame.id !== "COMM" &&
              !overriddenFrameIds.has(frame.id),
          )
          // The audio moves with the tag size, so byte offsets would go stale.
          .map(clearChapByteOffsets)
          // Sub-frame headers differ between v2.3 and v2.4.
          .map((frame) =>
            convertChapSubFrames({ frame, from: existing.majorVersion, to: majorVersion }),
          );

  const extraFrames = synthesizeExtraFrames({
    pictures: options.pictures,
    chapters,
    lyrics: options.lyrics,
    majorVersion,
  });
  const id3v2Bytes = writeId3v2({
    majorVersion,
    tag: options.tag,
    preserveFrames: [...extraFrames, ...preserved],
  });

  const apeBytes = buildApeBytesIfPresent(input, options);
  const id3v1Bytes = buildId3v1BytesIfRequested({ input, options: mp3Options, tag: options.tag });

  const out = Buffer.alloc(id3v2Bytes.length + audio.length + apeBytes.length + id3v1Bytes.length);
  let cursor = 0;
  out.set(id3v2Bytes, cursor);
  cursor += id3v2Bytes.length;
  out.set(audio, cursor);
  cursor += audio.length;
  if (apeBytes.length > 0) {
    out.set(apeBytes, cursor);
    cursor += apeBytes.length;
  }

  if (id3v1Bytes.length > 0) {
    out.set(id3v1Bytes, cursor);
  }

  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
};

/**
 * Resolve which ID3v2 frame IDs the new tag fully overrides.
 *
 * When the caller passes one of `pictures` / `chapters` / `lyrics` (even an
 * empty array), the corresponding pre-existing frames are dropped from the
 * preserved set so the writer doesn't emit duplicates alongside the
 * synthesized ones.
 *
 * @param options - User-supplied {@link WriteOptions}.
 * @returns The set of frame IDs the writer should remove from the preserved list.
 */
const pickOverriddenExtraFrames = (options: WriteOptions): Set<string> => {
  const ids = new Set<string>();
  if (options.pictures !== undefined) {
    for (const id of EXTRA_FRAME_IDS) {
      if (id === "APIC" || id === "PIC") {
        ids.add(id);
      }
    }
  }

  if (options.chapters !== undefined) {
    ids.add("CHAP");
    ids.add("CTOC");
  }

  if (options.lyrics !== undefined) {
    ids.add("USLT");
    ids.add("ULT");
    ids.add("SYLT");
    ids.add("SLT");
  }

  return ids;
};

/**
 * Synthesize the APE Tag bytes when the source MP3 carried one.
 *
 * The new tag mirrors the source's version + header presence so a v1 tag
 * stays a v1 tag and a v2 tag (with optional header) stays one — only the
 * field values are refreshed from `options.tag`.
 *
 * @param input - Original file bytes.
 * @param options - Public {@link WriteOptions} (the `tag` field is consumed).
 * @returns The encoded tag, or an empty array when no APE was present.
 */
const buildApeBytesIfPresent = (input: Uint8Array, options: WriteOptions): Uint8Array => {
  const existingApe = readApeTag(input);
  if (existingApe === undefined) {
    return new Uint8Array();
  }

  const apeTag = tagDataToApeTag({
    tag: options.tag,
    preserveItems: existingApe.items,
    version: existingApe.version,
    hasHeader: existingApe.hasHeader,
  });
  return writeApeTag({
    items: apeTag.items,
    version: apeTag.version,
    includeHeader: apeTag.hasHeader,
  });
};

/** Arguments for {@link buildId3v1BytesIfRequested}. */
type Id3v1Args = {
  /** Original file bytes. */
  input: Uint8Array;
  /** MP3 writer options (the `includeId3v1` flag is consulted). */
  options: Mp3WriteOptions;
  /** Tag fields to project into the ID3v1 trailer. */
  tag: WriteOptions["tag"];
};

/**
 * Decide whether to emit an ID3v1 trailer and synthesize its bytes.
 *
 * Default: emit when the source had one. The user can force either way via
 * `options.includeId3v1`.
 *
 * @returns The encoded trailer, or an empty array when not emitting.
 */
const buildId3v1BytesIfRequested = ({ input, options, tag }: Id3v1Args): Uint8Array => {
  const sourceHasId3v1 = readId3v1(input) !== undefined;
  const includeV1 = options.includeId3v1 ?? sourceHasId3v1;
  if (!includeV1) {
    return new Uint8Array();
  }

  return writeId3v1(buildId3v1FromTag(tag));
};
