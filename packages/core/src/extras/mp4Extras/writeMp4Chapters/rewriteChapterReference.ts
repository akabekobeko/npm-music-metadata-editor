import { Buffer } from "node:buffer";
import { listBoxes } from "../../../formats/mp4/atom/listBoxes.js";
import type { Atom } from "../../../formats/mp4/atom/types.js";
import { buildAtom } from "../../../formats/mp4/writeMp4/buildAtom.js";
import { sliceAtom } from "../../../formats/mp4/writeMp4/sliceAtom.js";

/** Arguments for {@link rewriteChapterReference}. */
type Args = {
  /** Whole-file bytes (where atom offsets point). */
  readonly source: Uint8Array;
  /** The `trak` to rewrite. */
  readonly trak: Atom;
  /** IDs of the chapter tracks being removed from the file. */
  readonly removedTrackIds: ReadonlySet<number>;
  /** ID of the new chapter track, when this `trak` is the one that refers to it. */
  readonly chapterTrackId?: number;
};

/**
 * Rewrite the chapter reference (`tref` / `chap`) of one track.
 *
 * - IDs of removed tracks are taken out of every `chap`. A `chap` left
 *   without IDs is dropped, and so is a `tref` left without boxes.
 * - With `chapterTrackId`, the track's first `chap` lists that ID first,
 *   followed by the IDs it already listed that are not removed. A track the
 *   chapter rewrite does not take out (chapter pictures in a codec it does
 *   not recognize, or one past the number of IDs the reader looks at) thus
 *   stays referenced instead of being left orphaned in the file. Without a
 *   `chap` one is appended to `tref`; without a `tref` one is appended to
 *   the `trak`.
 *
 * Other reference types (`tmcd`, `sync`, …) are kept byte for byte, as are
 * bytes at the end of `tref` that do not form a box. A `trak` that needs no
 * change is returned as the very bytes of the source.
 *
 * @returns The bytes of the `trak`, rewritten when needed.
 */
export const rewriteChapterReference = ({
  source,
  trak,
  removedTrackIds,
  chapterTrackId,
}: Args): Uint8Array => {
  const children = trak.children ?? [];
  const tref = children.find((child) => child.type === "tref");
  const update =
    tref === undefined
      ? chapterTrackId === undefined
        ? undefined
        : { bytes: buildAtom("tref", buildChap([chapterTrackId])) }
      : rewriteTref({ source, tref, removedTrackIds, chapterTrackId });
  if (update === undefined) {
    return sliceAtom(source, trak);
  }

  const replacement = update.bytes === undefined ? [] : [update.bytes];
  const parts = children.flatMap((child) =>
    child === tref ? replacement : [sliceAtom(source, child)],
  );
  if (tref === undefined) {
    parts.push(...replacement);
  }

  return buildAtom("trak", Buffer.concat(parts));
};

/** Arguments for {@link rewriteTref}. */
type RewriteTrefArgs = Omit<Args, "trak"> & {
  /** The existing `tref` atom. */
  readonly tref: Atom;
};

/**
 * Rewrite the boxes of an existing `tref`.
 *
 * @returns `undefined` when the `tref` needs no change; otherwise its new
 *   bytes, absent when nothing is left of it.
 */
const rewriteTref = ({
  source,
  tref,
  removedTrackIds,
  chapterTrackId,
}: RewriteTrefArgs): { bytes?: Uint8Array } | undefined => {
  const end = tref.payloadOffset + tref.payloadSize;
  const { boxes, stoppedAt } = listBoxes({ source, start: tref.payloadOffset, end });
  const view = Buffer.from(source.buffer, source.byteOffset, source.byteLength);
  const firstChap = boxes.find((box) => box.type === "chap");

  let changed = false;
  const parts = boxes.flatMap((box) => {
    if (box.type !== "chap") {
      return [sliceAtom(source, box)];
    }

    const count = Math.floor(box.payloadSize / 4);
    const ids = Array.from({ length: count }, (_, index) =>
      view.readUInt32BE(box.payloadOffset + index * 4),
    );
    const remaining = ids.filter((id) => !removedTrackIds.has(id));
    const kept =
      box === firstChap && chapterTrackId !== undefined
        ? [chapterTrackId, ...remaining.filter((id) => id !== chapterTrackId)]
        : remaining;
    if (kept.length === ids.length && kept.every((id, index) => id === ids[index])) {
      return [sliceAtom(source, box)];
    }

    changed = true;
    return kept.length === 0 ? [] : [buildChap(kept)];
  });
  if (firstChap === undefined && chapterTrackId !== undefined) {
    changed = true;
    parts.push(buildChap([chapterTrackId]));
  }

  if (!changed) {
    return undefined;
  }

  // Bytes the walk could not read as a box stay where they were: at the end.
  const tail = source.subarray(stoppedAt, end);
  return parts.length === 0 && tail.length === 0
    ? {}
    : { bytes: buildAtom("tref", Buffer.concat([...parts, tail])) };
};

/**
 * Build a `chap` box listing the given track IDs.
 *
 * @param trackIds - Track IDs to reference.
 * @returns The complete `chap` box.
 */
const buildChap = (trackIds: readonly number[]): Uint8Array => {
  const payload = Buffer.alloc(trackIds.length * 4);
  trackIds.forEach((id, index) => {
    payload.writeUInt32BE(id, index * 4);
  });

  return buildAtom("chap", payload);
};
