import { afterEach, beforeEach, expect, it } from "vitest";
import { isMmeError } from "../errors/mmeError.js";
import { clearRegistrations, registerFormat } from "../formats/registry.js";
import type { AudioFormat, ChapterInfo } from "../types.js";
import { writeMetadata } from "./writeMetadata.js";

beforeEach(() => {
  clearRegistrations();
});

afterEach(() => {
  clearRegistrations();
});

it("throws an MmeError(unsupported-format) when no writer is registered", async () => {
  registerFormat({
    format: "mp3",
    extensions: [".mp3"],
    detectSignature: (h) => h.length >= 3 && h[0] === 0x49 && h[1] === 0x44 && h[2] === 0x33,
  });
  try {
    await writeMetadata(new Uint8Array([0x49, 0x44, 0x33]), { tag: {} });
    expect.fail("expected writeMetadata to reject");
  } catch (error) {
    expect(isMmeError(error)).toBe(true);
    if (isMmeError(error)) {
      expect(error.code).toBe("unsupported-format");
      expect(error.message).toMatch(/no writer registered/i);
    }
  }
});

it("delegates to the registered writer when one exists", async () => {
  registerFormat({
    format: "mp3",
    extensions: [".mp3"],
    detectSignature: (h) => h.length >= 3 && h[0] === 0x49 && h[1] === 0x44 && h[2] === 0x33,
    write: async (input) => {
      const out = new Uint8Array(input.length + 1);
      out.set(input);
      out[input.length] = 0xff;
      return out;
    },
  });
  const out = await writeMetadata(new Uint8Array([0x49, 0x44, 0x33]), { tag: { title: "x" } });
  expect(out[3]).toBe(0xff);
});

const ALL_FORMATS: readonly AudioFormat[] = [
  "mp3",
  "flac",
  "mp4",
  "m4a",
  "ogg",
  "opus",
  "wav",
  "aiff",
  "wma",
  "ape",
];

/**
 * Register a writer for `format` that records whether it ran.
 *
 * @param format - Format to register.
 * @param keepsChapters - Optional `keepsChapters` hook of the registration.
 * @returns A probe whose `called` flag flips once the writer is invoked.
 */
const registerProbeWriter = (
  format: AudioFormat,
  keepsChapters?: () => boolean,
): { called: boolean } => {
  const probe = { called: false };
  registerFormat({
    format,
    extensions: [],
    detectSignature: () => false,
    write: async (input) => {
      probe.called = true;
      return input;
    },
    ...(keepsChapters === undefined ? {} : { keepsChapters }),
  });
  return probe;
};

it.each(ALL_FORMATS)("rejects invalid chapter times before the %s writer runs", async (format) => {
  const probe = registerProbeWriter(format);
  const error = await writeMetadata(new Uint8Array(4), {
    tag: {},
    chapters: [{ id: "ch1", startMs: 0, endMs: Number.NaN }],
    format,
  }).catch((e: unknown) => e);
  expect(isMmeError(error) && error.code).toBe("invalid-tag");
  expect(probe.called).toBe(false);
});

it.each<[string, ChapterInfo[]]>([
  ["NaN", [{ id: "ch1", startMs: Number.NaN, endMs: 1000 }]],
  ["Infinity", [{ id: "ch1", startMs: 0, endMs: Number.POSITIVE_INFINITY }]],
  ["a negative time", [{ id: "ch1", startMs: -1, endMs: 1000 }]],
  ["endMs < startMs", [{ id: "ch1", startMs: 1000, endMs: 999 }]],
  [
    "a violation in subChapters",
    [
      {
        id: "ch1",
        startMs: 0,
        endMs: 1000,
        subChapters: [{ id: "ch1-1", startMs: 500, endMs: 0 }],
      },
    ],
  ],
])("rejects chapters with %s", async (_label, chapters) => {
  const probe = registerProbeWriter("mp3");
  const error = await writeMetadata(new Uint8Array(4), { tag: {}, chapters, format: "mp3" }).catch(
    (e: unknown) => e,
  );
  expect(isMmeError(error) && error.code).toBe("invalid-tag");
  expect(probe.called).toBe(false);
});

it("passes valid, empty and omitted chapters through to the writer", async () => {
  const probe = registerProbeWriter("mp3");
  const input = new Uint8Array(4);
  await writeMetadata(input, { tag: {}, format: "mp3" });
  await writeMetadata(input, { tag: {}, chapters: [], format: "mp3" });
  await writeMetadata(input, {
    tag: {},
    chapters: [{ id: "ch1", startMs: 1000, endMs: 1000 }],
    format: "mp3",
  });
  expect(probe.called).toBe(true);
});

it("lets invalid chapters through when the format keeps them as they are", async () => {
  const probe = registerProbeWriter("mp3", () => true);
  await writeMetadata(new Uint8Array(4), {
    tag: {},
    chapters: [{ id: "ch1", startMs: 3000, endMs: 2000 }],
    format: "mp3",
  });
  expect(probe.called).toBe(true);
});

it("rejects invalid chapters the format would rewrite", async () => {
  const probe = registerProbeWriter("mp3", () => false);
  const error = await writeMetadata(new Uint8Array(4), {
    tag: {},
    chapters: [{ id: "ch1", startMs: 3000, endMs: 2000 }],
    format: "mp3",
  }).catch((e: unknown) => e);
  expect(isMmeError(error) && error.code).toBe("invalid-tag");
  expect(probe.called).toBe(false);
});

it("does not ask the format about chapters that pass validation", async () => {
  let asked = false;
  registerProbeWriter("mp3", () => {
    asked = true;
    return false;
  });
  await writeMetadata(new Uint8Array(4), {
    tag: {},
    chapters: [{ id: "ch1", startMs: 0, endMs: 1000 }],
    format: "mp3",
  });
  expect(asked).toBe(false);
});
