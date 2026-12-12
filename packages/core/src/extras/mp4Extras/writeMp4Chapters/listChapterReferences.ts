import { Buffer } from "node:buffer";
import { listBoxes } from "../../../formats/mp4/atom/listBoxes.js";
import type { Mp4Track } from "../readQuickTimeChapters/types.js";

/**
 * Collect every track ID that any `tref` / `chap` box of any track lists.
 *
 * The reader looks at the first `chap` of a track and at a capped number of
 * its IDs, which is enough to find the chapters. A rewrite has to know them
 * all: rewriting a `chap` moves the IDs that stay, so a title track the
 * reader could not see before can come into its view afterwards and read
 * back as the old chapters.
 *
 * @param source - Whole-file bytes (where atom offsets point).
 * @param tracks - All tracks of the file.
 * @returns The listed IDs, each once.
 */
export const listChapterReferences = (
  source: Uint8Array,
  tracks: readonly Mp4Track[],
): ReadonlySet<number> => {
  const view = Buffer.from(source.buffer, source.byteOffset, source.byteLength);
  const ids = new Set<number>();
  for (const { trak } of tracks) {
    const tref = trak.children?.find((child) => child.type === "tref");
    if (tref === undefined) {
      continue;
    }

    const { boxes } = listBoxes({
      source,
      start: tref.payloadOffset,
      end: tref.payloadOffset + tref.payloadSize,
    });
    for (const box of boxes) {
      if (box.type !== "chap") {
        continue;
      }

      const count = Math.floor(box.payloadSize / 4);
      for (let index = 0; index < count; index++) {
        ids.add(view.readUInt32BE(box.payloadOffset + index * 4));
      }
    }
  }

  return ids;
};
