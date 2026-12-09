import { Buffer } from "node:buffer";
import { buildChapterTrak } from "../../../extras/mp4Extras/writeMp4Chapters/buildChapterTrak.js";
import { rewriteChapterReference } from "../../../extras/mp4Extras/writeMp4Chapters/rewriteChapterReference.js";
import type { Mp4ChapterPlan } from "../../../extras/mp4Extras/writeMp4Chapters/types.js";
import type { Atom } from "../atom/types.js";
import { remapChunkOffsets } from "../chunkOffset/remapChunkOffsets.js";
import type { MoovLayout } from "./assembleFile.js";
import { buildAtom } from "./buildAtom.js";
import { concat } from "./concat.js";
import { sliceAtom } from "./sliceAtom.js";

/** Arguments for {@link buildMoovAtom}. */
type Args = {
  /** Whole-file bytes. */
  source: Uint8Array;
  /** The original `moov` atom. */
  moov: Atom;
  /** The newly built `udta` atom bytes. */
  newUdta: Uint8Array;
  /** Where things end up in the finished file. */
  layout: MoovLayout;
  /** The chapter rewrite to apply; omit to leave chapter tracks untouched. */
  chapterPlan?: Mp4ChapterPlan;
};

/**
 * Rebuild the `moov` atom: its `udta` child is replaced (or added) at the
 * end, and every chunk offset is moved to where its data now lies.
 *
 * With a chapter plan, the old chapter tracks are left out, the `tref` /
 * `chap` references and `next_track_ID` are updated, and the new chapter
 * track is placed right before `udta`.
 *
 * @returns The complete `moov` atom bytes.
 */
export const buildMoovAtom = ({ source, moov, newUdta, layout, chapterPlan }: Args): Uint8Array => {
  const children = (moov.children ?? []).filter(
    (child) => child.type !== "udta" && chapterPlan?.removedTraks.includes(child) !== true,
  );
  const kept = children.map((child) =>
    remapChunkOffsets(
      chapterPlan === undefined
        ? sliceAtom(source, child)
        : applyPlan({ source, child, chapterPlan }),
      layout.remap,
    ),
  );
  const track = chapterPlan?.track;
  const chapterTrak =
    track === undefined
      ? []
      : [buildChapterTrak({ ...track, chunkOffset: layout.chapterChunkOffset })];
  return buildAtom("moov", concat([...kept, ...chapterTrak, newUdta]));
};

/** Arguments for {@link applyPlan}. */
type ApplyPlanArgs = {
  /** Whole-file bytes. */
  source: Uint8Array;
  /** A child of `moov` that stays in the file. */
  child: Atom;
  /** The chapter rewrite being applied. */
  chapterPlan: Mp4ChapterPlan;
};

/**
 * Apply the chapter plan to one child of `moov`: the `tref` / `chap` of a
 * `trak`, or the `next_track_ID` of `mvhd`.
 *
 * @returns The bytes of the child, changed where the plan says so.
 */
const applyPlan = ({ source, child, chapterPlan }: ApplyPlanArgs): Uint8Array => {
  const { track, nextTrackId, removedTrackIds } = chapterPlan;
  if (child.type === "trak") {
    return rewriteChapterReference({
      source,
      trak: child,
      removedTrackIds,
      ...(child === track?.referrer ? { chapterTrackId: track.trackId } : {}),
    });
  }

  // Only the `mvhd` the value was read from is patched; a stray second one is left alone.
  if (
    child.type !== "mvhd" ||
    nextTrackId === undefined ||
    nextTrackId.offset < child.payloadOffset ||
    nextTrackId.offset + 4 > child.offset + child.size
  ) {
    return sliceAtom(source, child);
  }

  const patched = Buffer.from(sliceAtom(source, child));
  patched.writeUInt32BE(nextTrackId.value, nextTrackId.offset - child.offset);
  return new Uint8Array(patched.buffer, patched.byteOffset, patched.byteLength);
};
