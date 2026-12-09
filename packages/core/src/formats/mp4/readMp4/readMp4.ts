import { readMp4Lyrics } from "../../../extras/mp4Extras/readMp4Lyrics.js";
import { readNeroChapters } from "../../../extras/mp4Extras/readNeroChapters.js";
import { readQuickTimeChapters } from "../../../extras/mp4Extras/readQuickTimeChapters/readQuickTimeChapters.js";
import { selectMp4Chapters } from "../../../extras/mp4Extras/selectMp4Chapters.js";
import type { MetadataReadResult } from "../../../types.js";
import { computeDurationMs } from "./computeDurationMs.js";
import { parseMp4 } from "./parseMp4.js";
import { readBrands } from "./readBrands.js";
import { resolveMp4AudioFormat } from "./resolveMp4AudioFormat.js";

/**
 * Read MP4 / M4A metadata.
 *
 * Parses the atom tree, projects the iTunes ilst entries onto our common
 * {@link MetadataReadResult} shape, and surfaces the detected brand-derived
 * audio format. The audio data inside `mdat` is not touched.
 *
 * Chapters are read from both the Nero (`moov.udta.chpl`) and the QuickTime
 * (chapter text track) forms; `selectMp4Chapters` picks one. A broken chapter
 * structure never fails the read — it surfaces as a warning.
 *
 * @param source - Whole-file bytes.
 * @returns A {@link MetadataReadResult} populated from the iTunes metadata.
 */
export const readMp4 = async (source: Uint8Array): Promise<MetadataReadResult> => {
  const parsed = parseMp4(source);
  const brands = readBrands(source, parsed.tree);
  const lyrics = readMp4Lyrics(parsed.metadata.ilstAtoms);
  const durationMs = computeDurationMs(source, parsed.tree);
  const { chapters, warnings } = selectMp4Chapters({
    nero: readNeroChapters(source, parsed.tree),
    quickTime: readQuickTimeChapters(source, parsed.tree),
    durationMs,
  });
  return {
    audioFormat: resolveMp4AudioFormat(brands),
    tag: parsed.metadata.tag,
    pictures: parsed.metadata.pictures,
    chapters,
    ...(lyrics === undefined ? {} : { lyrics }),
    ...(durationMs === undefined ? {} : { durationMs }),
    ...(warnings.length === 0 ? {} : { warnings }),
  };
};
