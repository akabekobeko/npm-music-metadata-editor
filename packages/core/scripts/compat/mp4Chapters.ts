import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

import { readMetadata, writeMetadata } from "../../src/mme.js";
import type { ChapterInfo } from "../../src/types.js";

/**
 * Compatibility check for MP4 chapters written by this library.
 *
 * Encodes short AAC files with ffmpeg, adds / replaces / removes chapters with
 * `writeMetadata`, then asks ffprobe to read the chapters back and ffmpeg to
 * decode the audio to the end. See `scripts/compat/README.md`.
 */

const run = promisify(execFile);

const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const FFPROBE = process.env.FFPROBE ?? "ffprobe";

/** Length of the generated audio. The chapters below cover exactly this span. */
const DURATION_SEC = 60;

const ADDED: readonly ChapterInfo[] = [
  { id: "a", startMs: 0, endMs: 15_000, title: "Intro" },
  { id: "b", startMs: 15_000, endMs: 42_500, title: "第二章 Middle" },
  { id: "c", startMs: 42_500, endMs: 60_000, title: "Closing" },
];

const REPLACED: readonly ChapterInfo[] = [
  { id: "a", startMs: 0, endMs: 20_000, title: "Part 1" },
  { id: "b", startMs: 20_000, endMs: 60_000, title: "パート 2 – Fin" },
];

/** Chapters ffmpeg writes into the sources that start out with chapters. */
const FFMETADATA = `;FFMETADATA1
[CHAPTER]
TIMEBASE=1/1000
START=0
END=30000
title=ffmpeg one
[CHAPTER]
TIMEBASE=1/1000
START=30000
END=60000
title=ffmpeg 二
`;

/** A file ffmpeg produces, before this library touches it. */
type Source = {
  /** File name, also used as the label in the report. */
  name: string;
  /** Extra ffmpeg output options, e.g. `-movflags +faststart`. */
  flags: readonly string[];
  /** Whether ffmpeg writes {@link FFMETADATA} chapters into the file. */
  chapters: boolean;
};

const SOURCES: readonly Source[] = [
  { name: "moov-last.m4a", flags: [], chapters: false },
  { name: "moov-first.m4a", flags: ["-movflags", "+faststart"], chapters: false },
  { name: "moov-last.m4b", flags: [], chapters: false },
  { name: "moov-first.m4b", flags: ["-movflags", "+faststart"], chapters: false },
  { name: "ffmpeg-both.m4a", flags: [], chapters: true },
  { name: "ffmpeg-quicktime.m4a", flags: ["-movflags", "disable_chpl"], chapters: true },
  { name: "ffmpeg-both-moov-first.m4b", flags: ["-movflags", "+faststart"], chapters: true },
];

/** One chapter as ffprobe reports it, in milliseconds. */
type ProbedChapter = { startMs: number; endMs: number; title: string | undefined };

/** A chapter list reduced to what a check compares. */
type Comparable = readonly (readonly [number, number | undefined, string | undefined])[];

type Result = { label: string; check: string; ok: boolean; detail: string };

const results: Result[] = [];

const record = (result: Result): void => {
  results.push(result);
  const mark = result.ok ? "ok" : "NG";
  const detail = result.ok || result.detail === "" ? "" : ` -- ${result.detail}`;
  console.log(`${mark}  ${result.label}: ${result.check}${detail}`);
};

/** Run ffprobe on a file and return its chapters. Throws when ffprobe reports an error. */
const probeChapters = async (path: string): Promise<ProbedChapter[]> => {
  const { stdout, stderr } = await run(FFPROBE, [
    "-v",
    "error",
    "-show_chapters",
    "-show_format",
    "-of",
    "json",
    path,
  ]);
  if (stderr.trim() !== "") {
    throw new Error(`ffprobe reported: ${stderr.trim()}`);
  }

  const parsed = JSON.parse(stdout) as {
    chapters?: { start_time: string; end_time: string; tags?: { title?: string } }[];
  };
  return (parsed.chapters ?? []).map((chapter) => ({
    startMs: Math.round(Number(chapter.start_time) * 1000),
    endMs: Math.round(Number(chapter.end_time) * 1000),
    title: chapter.tags?.title,
  }));
};

/** Decode the first audio stream to the end and return the MD5 of the PCM. */
const decodeMd5 = async (path: string): Promise<string> => {
  const { stdout, stderr } = await run(FFMPEG, [
    "-v",
    "error",
    "-i",
    path,
    "-map",
    "0:a:0",
    "-f",
    "md5",
    "-",
  ]);
  if (stderr.trim() !== "") {
    throw new Error(`ffmpeg reported: ${stderr.trim()}`);
  }

  return stdout.trim();
};

/**
 * Overwrite the single occurrence of a four-character code inside `moov`, so
 * that a reader no longer recognizes that box. Used to make ffprobe read one
 * chapter format at a time.
 */
const maskFourcc = (bytes: Uint8Array, fourcc: string): Uint8Array => {
  const out = Buffer.from(bytes);
  let offset = 0;
  while (offset + 8 <= out.length) {
    const size32 = out.readUInt32BE(offset);
    const type = out.toString("latin1", offset + 4, offset + 8);
    const size =
      size32 === 1
        ? Number(out.readBigUInt64BE(offset + 8))
        : size32 === 0
          ? out.length - offset
          : size32;
    if (size < 8) {
      break;
    }

    if (type === "moov") {
      const moov = out.subarray(offset, offset + size);
      const at = moov.indexOf(fourcc, 0, "latin1");
      if (at < 0 || moov.indexOf(fourcc, at + 1, "latin1") >= 0) {
        throw new Error(`expected exactly one "${fourcc}" in moov`);
      }

      moov.write("skip", at, 4, "latin1");
      return out;
    }

    offset += size;
  }

  throw new Error("moov not found");
};

const sameList = (actual: Comparable, expected: Comparable): Result["detail"] | undefined => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  return a === e ? undefined : `expected ${e}, got ${a}`;
};

/** Run one check, turning a thrown error or a mismatch into a failed result. */
const check = async (
  target: { label: string; check: string },
  body: () => Promise<string | undefined>,
): Promise<void> => {
  try {
    const detail = await body();
    record({ ...target, ok: detail === undefined, detail: detail ?? "" });
  } catch (error) {
    record({ ...target, ok: false, detail: (error as Error).message });
  }
};

/**
 * Verify one written file: what ffprobe reads (both formats together and each
 * on its own), what this library reads, and that the audio still decodes to
 * the same PCM as the source.
 */
const verify = async (
  file: { label: string; path: string; workDir: string; sourceMd5: string },
  expected: readonly ChapterInfo[],
): Promise<void> => {
  const { label, path, workDir, sourceMd5 } = file;
  const starts: Comparable = expected.map((c) => [c.startMs, undefined, c.title]);
  const full: Comparable = expected.map((c) => [c.startMs, c.endMs, c.title]);

  await check({ label, check: "ffprobe -show_chapters" }, async () => {
    const probed = await probeChapters(path);
    return sameList(
      probed.map((c) => [c.startMs, undefined, c.title]),
      starts,
    );
  });

  if (expected.length > 0) {
    const bytes = new Uint8Array(await readFile(path));

    await check({ label, check: "ffprobe, QuickTime track only" }, async () => {
      const masked = join(workDir, `masked-quicktime-${label.replaceAll(/[^\w.-]/g, "_")}`);
      await writeFile(masked, maskFourcc(bytes, "chpl"));
      const probed = await probeChapters(masked);
      return sameList(
        probed.map((c) => [c.startMs, c.endMs, c.title]),
        full,
      );
    });

    await check({ label, check: "ffprobe, Nero chpl only" }, async () => {
      const masked = join(workDir, `masked-nero-${label.replaceAll(/[^\w.-]/g, "_")}`);
      await writeFile(masked, maskFourcc(bytes, "chap"));
      const probed = await probeChapters(masked);
      return sameList(
        probed.map((c) => [c.startMs, undefined, c.title]),
        starts,
      );
    });
  }

  await check({ label, check: "readMetadata" }, async () => {
    const { chapters } = await readMetadata(path);
    return sameList(
      chapters.map((c) => [c.startMs, c.endMs, c.title]),
      full,
    );
  });

  await check({ label, check: "audio decodes to the same PCM" }, async () => {
    const md5 = await decodeMd5(path);
    return md5 === sourceMd5 ? undefined : `expected ${sourceMd5}, got ${md5}`;
  });
};

/** Encode one source file with ffmpeg. */
const encodeSource = async (source: Source, workDir: string): Promise<string> => {
  const path = join(workDir, source.name);
  const input = [
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=440:sample_rate=44100:duration=${DURATION_SEC}`,
  ];
  const chapterInput = source.chapters
    ? ["-i", join(workDir, "chapters.txt"), "-map_metadata", "1", "-map_chapters", "1"]
    : [];
  await run(FFMPEG, [
    "-v",
    "error",
    "-y",
    ...input,
    ...chapterInput,
    "-map",
    "0:a",
    "-ac",
    "1",
    "-c:a",
    "aac",
    "-b:a",
    "32k",
    ...source.flags,
    path,
  ]);
  return path;
};

/** Apply add / replace / remove to one source and verify each output. */
const exercise = async (source: Source, workDir: string): Promise<void> => {
  const sourcePath = await encodeSource(source, workDir);
  const sourceMd5 = await decodeMd5(sourcePath);
  const steps: readonly (readonly [string, readonly ChapterInfo[]])[] = source.chapters
    ? [
        ["replace", REPLACED],
        ["remove", []],
      ]
    : [
        ["add", ADDED],
        ["replace", REPLACED],
        ["remove", []],
      ];

  let current = sourcePath;
  for (const [step, chapters] of steps) {
    const dot = source.name.lastIndexOf(".");
    const outPath = join(workDir, `${source.name.slice(0, dot)}.${step}${source.name.slice(dot)}`);
    const label = `${source.name} ${step}`;
    try {
      await writeFile(outPath, await writeMetadata(current, { tag: {}, chapters }));
    } catch (error) {
      record({ label, check: "writeMetadata", ok: false, detail: (error as Error).message });
      return;
    }

    await verify({ label, path: outPath, workDir, sourceMd5 }, chapters);
    current = outPath;
  }
};

const toolVersion = async (tool: string): Promise<string> => {
  try {
    const { stdout } = await run(tool, ["-version"]);
    return stdout.split("\n")[0] ?? "";
  } catch (error) {
    throw new Error(
      `cannot run "${tool}" (${(error as Error).message}). Install FFmpeg, or point the FFMPEG / FFPROBE environment variables at the binaries.`,
    );
  }
};

const main = async (): Promise<void> => {
  const outIndex = process.argv.indexOf("--out");
  const outArg = outIndex >= 0 ? process.argv[outIndex + 1] : undefined;
  const workDir =
    outArg === undefined ? await mkdtemp(join(tmpdir(), "mme-compat-")) : resolve(outArg);
  await mkdir(workDir, { recursive: true });

  try {
    console.log(await toolVersion(FFMPEG));
    console.log(await toolVersion(FFPROBE));
    await writeFile(join(workDir, "chapters.txt"), FFMETADATA);
    for (const source of SOURCES) {
      await exercise(source, workDir);
    }
  } finally {
    if (outArg === undefined) {
      await rm(workDir, { recursive: true, force: true });
    }
  }

  const failed = results.filter((result) => !result.ok).length;
  console.log(`${results.length - failed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }
};

try {
  await main();
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
