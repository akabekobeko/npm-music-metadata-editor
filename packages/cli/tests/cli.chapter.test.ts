import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ExitCode } from "../src/errors/exitCodes.js";
import { runCli } from "./cliRunner.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (relativePath: string): string => path.resolve(here, "fixtures", relativePath);

/** Chapter fields the tests compare. */
type ListedChapter = {
  readonly id: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly title?: string;
  readonly url?: string;
  readonly subChapters?: readonly ListedChapter[];
};

let workDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), "mme-chapter-e2e-"));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

/** Copy a fixture into the work directory and return the copy's path. */
const prepare = async (relativePath: string): Promise<string> => {
  const target = path.join(workDir, path.basename(relativePath));
  await copyFile(fixture(relativePath), target);
  return target;
};

/** Write a document into the work directory and return its path. */
const writeDocument = async (name: string, content: string): Promise<string> => {
  const target = path.join(workDir, name);
  await writeFile(target, content);
  return target;
};

/** Run `mme chapter list <file>` and parse the JSON output. */
const listChapters = async (file: string): Promise<readonly ListedChapter[]> => {
  const list = await runCli(["chapter", "list", file]);
  expect(list.exitCode).toBe(ExitCode.Success);
  return JSON.parse(list.stdout) as readonly ListedChapter[];
};

const sampleChapters = [
  { id: "ch1", startMs: 0, endMs: 1500, title: "Intro" },
  { id: "ch2", startMs: 1500, endMs: 3000, title: "Verse" },
];

/** Formats that carry chapters, with the fixture each is tested on. */
const SUPPORTED_FIXTURES = [
  ["MP3", "mp3/sample.mp3"],
  ["M4A", "mp4/basic.m4a"],
  ["FLAC", "flac/basic.flac"],
  ["Ogg Vorbis", "ogg/vorbis-basic.ogg"],
  ["Opus", "ogg/opus-basic.opus"],
] as const;

/** Formats that cannot carry chapters. */
const UNSUPPORTED_FIXTURES = [
  ["WMA", "wma/content-only.wma"],
  ["APE", "ape/basic.ape"],
] as const;

it("set --json writes chapters and list reads them back", async () => {
  const file = await prepare("mp3/sample.mp3");
  const jsonPath = await writeDocument("chapters.json", JSON.stringify(sampleChapters));

  const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
  expect(set.exitCode).toBe(ExitCode.Success);
  expect(set.stderr).toBe(`[mme] wrote: ${file}\n`);

  const listed = await listChapters(file);
  expect(listed).toEqual(sampleChapters);
});

it("list output can be passed back to set --json", async () => {
  const file = await prepare("mp3/sample.mp3");
  const jsonPath = await writeDocument("chapters.json", JSON.stringify(sampleChapters));
  await runCli(["chapter", "set", file, "--json", jsonPath]);
  const list = await runCli(["chapter", "list", file]);

  const other = path.join(workDir, "other.mp3");
  await copyFile(fixture("mp3/sample.mp3"), other);
  const set = await runCli(["chapter", "set", other, "--json", "-"], {
    stdin: new Uint8Array(Buffer.from(list.stdout, "utf8")),
  });
  expect(set.exitCode).toBe(ExitCode.Success);
  expect(await listChapters(other)).toEqual(sampleChapters);
});

it("list output stays valid input when the last chapter starts past the track's end", async () => {
  const file = await prepare("mp3/sample.mp3");
  const jsonPath = await writeDocument(
    "chapters.json",
    JSON.stringify([
      { startMs: 0, title: "Intro" },
      { startMs: 360_000_000, title: "Past the end" },
    ]),
  );
  await runCli(["chapter", "set", file, "--json", jsonPath]);

  const list = await runCli(["chapter", "list", file]);
  const listed = JSON.parse(list.stdout) as readonly ListedChapter[];
  expect(listed[1]).toMatchObject({ startMs: 360_000_000, endMs: 360_000_000 });

  const set = await runCli(["chapter", "set", file, "--json", "-"], {
    stdin: new Uint8Array(Buffer.from(list.stdout, "utf8")),
  });
  expect(set.exitCode).toBe(ExitCode.Success);
  expect(await listChapters(file)).toEqual(listed);
});

it("set --json fills in omitted id / endMs and sorts by startMs", async () => {
  const file = await prepare("mp3/sample.mp3");
  const jsonPath = await writeDocument(
    "chapters.json",
    JSON.stringify([
      { startMs: 15000, title: "Creating a new production" },
      { startMs: 0, title: "Intro" },
      { id: "outro", startMs: 20000, endMs: 20500, title: "Outro" },
    ]),
  );

  const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
  expect(set.exitCode).toBe(ExitCode.Success);
  expect(await listChapters(file)).toEqual([
    { id: "chp1", startMs: 0, endMs: 15000, title: "Intro" },
    { id: "chp2", startMs: 15000, endMs: 20000, title: "Creating a new production" },
    { id: "outro", startMs: 20000, endMs: 20500, title: "Outro" },
  ]);
});

it("set --json accepts a single chapter with only startMs and title", async () => {
  const file = await prepare("mp3/sample.mp3");
  const jsonPath = await writeDocument("chapters.json", '[{ "startMs": 0, "title": "Intro" }]');

  const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
  expect(set.exitCode).toBe(ExitCode.Success);
  const listed = await listChapters(file);
  expect(listed).toHaveLength(1);
  expect(listed[0]).toMatchObject({ id: "chp1", startMs: 0, title: "Intro" });
  expect(listed[0]?.endMs).toBeGreaterThanOrEqual(0);
});

it("set --json flattens subChapters to the leaves on ID3v2, with a note", async () => {
  const file = await prepare("mp3/sample.mp3");
  const children = [
    { id: "a", startMs: 0, endMs: 1000, title: "A" },
    { id: "b", startMs: 1000, endMs: 2000, title: "B" },
  ];
  const parent = { id: "part1", startMs: 0, endMs: 2000, title: "Part 1" };
  const jsonPath = await writeDocument(
    "chapters.json",
    JSON.stringify([{ ...parent, subChapters: children }]),
  );

  const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
  expect(set.exitCode).toBe(ExitCode.Success);
  expect(set.stderr).toBe(
    `[mme] note: MP3 cannot store nested chapters; 1 parent chapter dropped\n[mme] wrote: ${file}\n`,
  );
  // Core's ID3v2 writer lists the leaf chapters in one flat table of contents.
  expect(await listChapters(file)).toEqual(children);
});

it("set --json flattens subChapters to the leaves on other formats, with a note", async () => {
  const file = await prepare("flac/basic.flac");
  const jsonPath = await writeDocument(
    "chapters.json",
    JSON.stringify([
      {
        startMs: 0,
        title: "Part 1",
        subChapters: [
          { id: "a", startMs: 0, endMs: 20, title: "A" },
          { id: "b", startMs: 20, endMs: 40, title: "B" },
        ],
      },
    ]),
  );

  const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
  expect(set.exitCode).toBe(ExitCode.Success);
  expect(set.stderr).toBe(
    `[mme] note: FLAC cannot store nested chapters; 1 parent chapter dropped\n[mme] wrote: ${file}\n`,
  );
  expect((await listChapters(file)).map(({ startMs, title }) => ({ startMs, title }))).toEqual([
    { startMs: 0, title: "A" },
    { startMs: 20, title: "B" },
  ]);
});

it("set rejects a generated id that collides with a nested id (exit 2)", async () => {
  const file = await prepare("mp3/sample.mp3");
  const jsonPath = await writeDocument(
    "chapters.json",
    JSON.stringify([{ startMs: 0, subChapters: [{ id: "chp1", startMs: 0, endMs: 1000 }] }]),
  );
  const before = await readFile(file);

  const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
  expect(set.exitCode).toBe(ExitCode.Usage);
  expect(set.stderr).toContain('generated "id" value "chp1"');
  expect(await readFile(file)).toEqual(before);
});

it("list --pretty renders the documented table layout", async () => {
  const file = await prepare("mp3/sample.mp3");
  const jsonPath = await writeDocument("chapters.json", JSON.stringify(sampleChapters));
  await runCli(["chapter", "set", file, "--json", jsonPath]);

  const result = await runCli(["chapter", "list", file, "--pretty"]);
  expect(result.exitCode).toBe(ExitCode.Success);
  expect(result.stdout).toContain("start");
  expect(result.stdout).toContain("end");
  expect(result.stdout).toContain("Intro");
  expect(result.stdout).toContain("00:00:00");
  expect(result.stdout).toContain("00:00:01");
});

it("set rejects duplicate startMs (exit 2) and leaves the file alone", async () => {
  const file = await prepare("mp3/sample.mp3");
  const jsonPath = await writeDocument(
    "chapters.json",
    JSON.stringify([
      { id: "a", startMs: 1000, endMs: 2000 },
      { id: "b", startMs: 1000, endMs: 1500 },
    ]),
  );
  const before = await readFile(file);

  const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
  expect(set.exitCode).toBe(ExitCode.Usage);
  expect(set.stderr).toContain('duplicate "startMs" value 1000');
  expect(await readFile(file)).toEqual(before);
});

it("set rejects duplicate ids (exit 2)", async () => {
  const file = await prepare("mp3/sample.mp3");
  const jsonPath = await writeDocument(
    "chapters.json",
    JSON.stringify([
      { id: "dup", startMs: 0, endMs: 500 },
      { id: "dup", startMs: 500, endMs: 1000 },
    ]),
  );
  const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
  expect(set.exitCode).toBe(ExitCode.Usage);
  expect(set.stderr).toContain('duplicate "id"');
});

it("set rejects a negative startMs (exit 2)", async () => {
  const file = await prepare("mp3/sample.mp3");
  const jsonPath = await writeDocument("chapters.json", '[{ "startMs": -1 }]');
  const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
  expect(set.exitCode).toBe(ExitCode.Usage);
  expect(set.stderr).toContain('"startMs" must be a finite number >= 0');
});

it("set --json - reads from stdin", async () => {
  const file = await prepare("mp3/sample.mp3");
  const payload = Buffer.from(JSON.stringify(sampleChapters), "utf8");
  const set = await runCli(["chapter", "set", file, "--json", "-"], {
    stdin: new Uint8Array(payload),
  });
  expect(set.exitCode).toBe(ExitCode.Success);
  expect((await listChapters(file)).map((c) => c.id)).toEqual(["ch1", "ch2"]);
});

it("set --text writes chapters from timed text", async () => {
  const file = await prepare("mp3/sample.mp3");
  const textPath = await writeDocument(
    "chapters.txt",
    "﻿# My chapters\n00:00:00.000 Intro\n\n0:15 Creating a new production\n01:51.5\n",
  );

  const set = await runCli(["chapter", "set", file, "--text", textPath]);
  expect(set.exitCode).toBe(ExitCode.Success);
  const listed = await listChapters(file);
  expect(listed.map(({ startMs, title }) => ({ startMs, title }))).toEqual([
    { startMs: 0, title: "Intro" },
    { startMs: 15000, title: "Creating a new production" },
    { startMs: 111500, title: undefined },
  ]);
  expect(listed.map((c) => c.endMs).slice(0, 2)).toEqual([15000, 111500]);
});

it("set --text names the line it cannot read (exit 2)", async () => {
  const file = await prepare("mp3/sample.mp3");
  const textPath = await writeDocument("chapters.txt", "00:00:00 Intro\nVerse 00:00:10\n");
  const before = await readFile(file);

  const set = await runCli(["chapter", "set", file, "--text", textPath]);
  expect(set.exitCode).toBe(ExitCode.Usage);
  expect(set.stderr).toContain("--text: line 2:");
  expect(await readFile(file)).toEqual(before);
});

it("list --text output can be piped into set --text -", async () => {
  const file = await prepare("mp3/sample.mp3");
  const jsonPath = await writeDocument(
    "chapters.json",
    JSON.stringify([
      { startMs: 0, title: "Intro", url: "https://example.com/" },
      { startMs: 15000, title: "Creating a new production" },
      { startMs: 111500 },
    ]),
  );
  await runCli(["chapter", "set", file, "--json", jsonPath]);

  const text = await runCli(["chapter", "list", file, "--text"]);
  expect(text.exitCode).toBe(ExitCode.Success);
  expect(text.stdout).toBe(
    "00:00:00.000 Intro\n00:00:15.000 Creating a new production\n00:01:51.500\n",
  );

  const other = await prepare("flac/basic.flac");
  const set = await runCli(["chapter", "set", other, "--text", "-"], {
    stdin: new Uint8Array(Buffer.from(text.stdout, "utf8")),
  });
  expect(set.exitCode).toBe(ExitCode.Success);

  const [source, copy] = [await listChapters(file), await listChapters(other)];
  const timesAndTitles = (chapters: readonly ListedChapter[]) =>
    chapters.map(({ startMs, title }) => ({ startMs, title }));
  expect(timesAndTitles(copy)).toEqual(timesAndTitles(source));
  expect(copy.every((chapter) => chapter.url === undefined)).toBe(true);
});

it("list rejects --pretty with --text (exit 2)", async () => {
  const file = await prepare("mp3/sample.mp3");
  const result = await runCli(["chapter", "list", file, "--pretty", "--text"]);
  expect(result.exitCode).toBe(ExitCode.Usage);
  expect(result.stderr).toContain("--pretty and --text are mutually exclusive");
});

it("set rejects --json with --text (exit 2)", async () => {
  const file = await prepare("mp3/sample.mp3");
  const result = await runCli(["chapter", "set", file, "--json", "a.json", "--text", "a.txt"]);
  expect(result.exitCode).toBe(ExitCode.Usage);
  expect(result.stderr).toContain("--json and --text are mutually exclusive");
});

it("set requires --json or --text (exit 2)", async () => {
  const file = await prepare("mp3/sample.mp3");
  const result = await runCli(["chapter", "set", file]);
  expect(result.exitCode).toBe(ExitCode.Usage);
  expect(result.stderr).toContain("one of --json <path> or --text <path> is required");
});

it("clear empties the chapter list", async () => {
  const file = await prepare("mp3/sample.mp3");
  const jsonPath = await writeDocument("chapters.json", JSON.stringify(sampleChapters));
  await runCli(["chapter", "set", file, "--json", jsonPath]);

  const cleared = await runCli(["chapter", "clear", file]);
  expect(cleared.exitCode).toBe(ExitCode.Success);
  expect(await listChapters(file)).toEqual([]);
});

it.each(SUPPORTED_FIXTURES)("set → list agrees on %s", async (_label, relativePath) => {
  const file = await prepare(relativePath);
  const textPath = await writeDocument(
    "chapters.txt",
    "00:00:00.000 Intro\n00:00:00.020 Creating a new production\n00:00:00.050 Outro\n",
  );

  const set = await runCli(["chapter", "set", file, "--text", textPath]);
  expect(set.exitCode).toBe(ExitCode.Success);
  expect(set.stderr).toBe(`[mme] wrote: ${file}\n`);

  const listed = await listChapters(file);
  expect(listed.map(({ startMs, title }) => ({ startMs, title }))).toEqual([
    { startMs: 0, title: "Intro" },
    { startMs: 20, title: "Creating a new production" },
    { startMs: 50, title: "Outro" },
  ]);
  expect(listed.map((c) => c.endMs).slice(0, 2)).toEqual([20, 50]);
  expect(listed.every((c) => c.id !== "")).toBe(true);

  const text = await runCli(["chapter", "list", file, "--text"]);
  expect(text.stdout).toBe(
    "00:00:00.000 Intro\n00:00:00.020 Creating a new production\n00:00:00.050 Outro\n",
  );

  const cleared = await runCli(["chapter", "clear", file]);
  expect(cleared.exitCode).toBe(ExitCode.Success);
  expect(await listChapters(file)).toEqual([]);
});

it.each(UNSUPPORTED_FIXTURES)(
  "set fails on %s and leaves the file alone",
  async (label, relativePath) => {
    const file = await prepare(relativePath);
    const jsonPath = await writeDocument("chapters.json", JSON.stringify(sampleChapters));
    const before = await readFile(file);

    const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
    expect(set.exitCode).toBe(ExitCode.UnsupportedFormat);
    expect(set.stderr).toBe(`[mme] error: ${label} does not support chapters\n`);
    expect(await readFile(file)).toEqual(before);
  },
);

it.each(UNSUPPORTED_FIXTURES)(
  "list prints an empty list and clear does nothing on %s",
  async (label, relativePath) => {
    const file = await prepare(relativePath);
    const before = await readFile(file);

    expect(await listChapters(file)).toEqual([]);

    const cleared = await runCli(["chapter", "clear", file]);
    expect(cleared.exitCode).toBe(ExitCode.Success);
    expect(cleared.stderr).toBe(
      `[mme] note: ${label} does not support chapters; nothing to clear\n`,
    );
    expect(await readFile(file)).toEqual(before);
  },
);

it("set notes the fields the format cannot store and still writes", async () => {
  const file = await prepare("mp4/basic.m4a");
  const jsonPath = await writeDocument(
    "chapters.json",
    JSON.stringify([
      { startMs: 0, title: "Intro", url: "https://example.com/" },
      { startMs: 20, title: "Outro", url: "https://example.com/outro" },
    ]),
  );

  const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
  expect(set.exitCode).toBe(ExitCode.Success);
  expect(set.stderr).toBe(
    `[mme] note: M4A cannot store chapter URLs; 2 dropped\n[mme] wrote: ${file}\n`,
  );
  expect((await listChapters(file)).map((c) => c.title)).toEqual(["Intro", "Outro"]);
});

it("set keeps the url on FLAC without a note", async () => {
  const file = await prepare("flac/basic.flac");
  const jsonPath = await writeDocument(
    "chapters.json",
    JSON.stringify([{ startMs: 0, title: "Intro", url: "https://example.com/" }]),
  );

  const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
  expect(set.stderr).toBe(`[mme] wrote: ${file}\n`);
  expect((await listChapters(file))[0]?.url).toBe("https://example.com/");
});

/**
 * Replace the ID3v2 tag of an MP3 with a v2.3 tag of `count` bare `CHAP`
 * frames, as another tool could write it (core itself stops at 255).
 */
const writeChapFrames = async (file: string, count: number): Promise<void> => {
  const source = await readFile(file);
  const hasTag = source.subarray(0, 3).toString("latin1") === "ID3";
  const tagSize = hasTag
    ? 10 +
      ((source[6] ?? 0) << 21) +
      ((source[7] ?? 0) << 14) +
      ((source[8] ?? 0) << 7) +
      (source[9] ?? 0)
    : 0;
  const frames = Array.from({ length: count }, (_, i) => {
    const body = Buffer.concat([
      Buffer.from(`c${i}\0`, "latin1"),
      Buffer.alloc(8),
      Buffer.alloc(8, 0xff),
    ]);
    body.writeUInt32BE(i * 1000, body.length - 16);
    body.writeUInt32BE((i + 1) * 1000, body.length - 12);
    const header = Buffer.alloc(10);
    header.write("CHAP", 0, "latin1");
    header.writeUInt32BE(body.length, 4);
    return Buffer.concat([header, body]);
  });
  const payload = Buffer.concat(frames);
  const header = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]);
  header[6] = (payload.length >> 21) & 0x7f;
  header[7] = (payload.length >> 14) & 0x7f;
  header[8] = (payload.length >> 7) & 0x7f;
  header[9] = payload.length & 0x7f;
  await writeFile(file, Buffer.concat([header, payload, source.subarray(tagSize)]));
};

it("set notes the chapters past the ID3v2 limit only when they are not written", async () => {
  const file = await prepare("mp3/sample.mp3");
  await writeChapFrames(file, 300);
  const listed = await listChapters(file);
  expect(listed).toHaveLength(300);

  // The same list as in the file: core keeps the frames, so nothing is cut.
  const samePath = await writeDocument("same.json", JSON.stringify(listed));
  const same = await runCli(["chapter", "set", file, "--json", samePath]);
  expect(same.exitCode).toBe(ExitCode.Success);
  expect(same.stderr).toBe(`[mme] wrote: ${file}\n`);
  expect(await listChapters(file)).toHaveLength(300);

  // A changed list is rewritten, and the rewrite stops at 255.
  const edited = listed.map((chapter, i) => (i === 0 ? { ...chapter, title: "Edited" } : chapter));
  const editedPath = await writeDocument("edited.json", JSON.stringify(edited));
  const changed = await runCli(["chapter", "set", file, "--json", editedPath]);
  expect(changed.exitCode).toBe(ExitCode.Success);
  expect(changed.stderr).toBe(
    `[mme] note: MP3 stores at most 255 chapters; 45 not written\n[mme] wrote: ${file}\n`,
  );
  expect(await listChapters(file)).toHaveLength(255);
});

it("set notes the chapters past the Nero limit of MP4", async () => {
  const file = await prepare("mp4/basic.m4a");
  const text = Array.from(
    { length: 260 },
    (_, i) => `00:00:00.${String(i).padStart(3, "0")} C${i}`,
  );
  const textPath = await writeDocument("chapters.txt", `${text.join("\n")}\n`);

  const set = await runCli(["chapter", "set", file, "--text", textPath]);
  expect(set.exitCode).toBe(ExitCode.Success);
  expect(set.stderr).toContain(
    "[mme] note: M4A stores at most 255 chapters in the Nero list; 5 not written there\n",
  );
});

it("list warns about chapter pictures on stderr", async () => {
  const file = await prepare("mp4/chapters-quicktime-pictures.m4a");
  const list = await runCli(["chapter", "list", file]);
  expect(list.exitCode).toBe(ExitCode.Success);
  expect(list.stderr.trimEnd().split("\n")).toHaveLength(1);
  expect(list.stderr).toMatch(/^\[warn\] .*picture/);
  expect((JSON.parse(list.stdout) as unknown[]).length).toBeGreaterThan(0);
});

it("set refuses to remove chapter pictures without --overwrite-pictures", async () => {
  const file = await prepare("mp4/chapters-quicktime-pictures.m4a");
  const jsonPath = await writeDocument("chapters.json", '[{ "startMs": 0, "title": "New" }]');
  const before = await readFile(file);

  const set = await runCli(["chapter", "set", file, "--json", jsonPath]);
  expect(set.exitCode).toBe(ExitCode.Failure);
  expect(set.stderr).toBe(
    `[mme] error: ${file} has chapter pictures that would be removed; pass --overwrite-pictures to replace the chapters\n`,
  );
  expect(await readFile(file)).toEqual(before);
});

it("set --overwrite-pictures replaces the chapters and notes the removal", async () => {
  const file = await prepare("mp4/chapters-quicktime-pictures.m4a");
  const jsonPath = await writeDocument("chapters.json", '[{ "startMs": 0, "title": "New" }]');

  const set = await runCli(["chapter", "set", file, "--json", jsonPath, "--overwrite-pictures"]);
  expect(set.exitCode).toBe(ExitCode.Success);
  expect(set.stderr).toBe(`[mme] note: chapter pictures removed\n[mme] wrote: ${file}\n`);
  expect((await listChapters(file)).map((c) => c.title)).toEqual(["New"]);

  const list = await runCli(["chapter", "list", file]);
  expect(list.stderr).toBe("");
});

it("set --overwrite-pictures keeps the pictures when the chapters are unchanged", async () => {
  const file = await prepare("mp4/chapters-quicktime-pictures.m4a");
  const current = await runCli(["chapter", "list", file]);

  const set = await runCli(["chapter", "set", file, "--json", "-", "--overwrite-pictures"], {
    stdin: new Uint8Array(Buffer.from(current.stdout, "utf8")),
  });
  expect(set.exitCode).toBe(ExitCode.Success);
  expect(set.stderr).toBe(`[mme] wrote: ${file}\n`);

  const after = await runCli(["chapter", "list", file]);
  expect(after.stdout).toBe(current.stdout);
  expect(after.stderr).toBe(current.stderr);
  expect(after.stderr).toMatch(/^\[warn\] .*picture/);
});

it("clear refuses to remove chapter pictures without --overwrite-pictures", async () => {
  const file = await prepare("mp4/chapters-quicktime-pictures.m4a");
  const before = await readFile(file);

  const cleared = await runCli(["chapter", "clear", file]);
  expect(cleared.exitCode).toBe(ExitCode.Failure);
  expect(cleared.stderr).toContain("pass --overwrite-pictures");
  expect(await readFile(file)).toEqual(before);
});

it("clear --overwrite-pictures removes the chapters and notes the removal", async () => {
  const file = await prepare("mp4/chapters-quicktime-pictures.m4a");

  const cleared = await runCli(["chapter", "clear", file, "--overwrite-pictures"]);
  expect(cleared.exitCode).toBe(ExitCode.Success);
  expect(cleared.stderr).toBe(`[mme] note: chapter pictures removed\n[mme] wrote: ${file}\n`);
  expect(await listChapters(file)).toEqual([]);
});

it.each([
  ["a file without chapter pictures", "mp4/basic.m4a"],
  ["a format other than MP4", "flac/basic.flac"],
])("--overwrite-pictures changes nothing on %s", async (_label, relativePath) => {
  const jsonPath = await writeDocument("chapters.json", '[{ "startMs": 0, "title": "New" }]');
  const plain = await prepare(relativePath);
  const flagged = path.join(workDir, `flagged${path.extname(relativePath)}`);
  await copyFile(fixture(relativePath), flagged);

  const without = await runCli(["chapter", "set", plain, "--json", jsonPath]);
  const withFlag = await runCli([
    "chapter",
    "set",
    flagged,
    "--json",
    jsonPath,
    "--overwrite-pictures",
  ]);
  expect(without.stderr).toBe(`[mme] wrote: ${plain}\n`);
  expect(withFlag.stderr).toBe(`[mme] wrote: ${flagged}\n`);
  expect(await readFile(flagged)).toEqual(await readFile(plain));
});

it("mme write leaves chapter pictures alone", async () => {
  const file = await prepare("mp4/chapters-quicktime-pictures.m4a");
  const before = await runCli(["chapter", "list", file]);

  const write = await runCli(["write", file, "--title", "New title"]);
  expect(write.exitCode).toBe(ExitCode.Success);

  const after = await runCli(["chapter", "list", file]);
  expect(after.stdout).toBe(before.stdout);
  expect(after.stderr).toBe(before.stderr);
});
