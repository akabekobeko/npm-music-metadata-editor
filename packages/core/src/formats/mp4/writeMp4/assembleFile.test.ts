import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import type { Atom } from "../atom/types.js";
import { assembleFile, type MoovLayout } from "./assembleFile.js";

/** `ftyp`-like prefix, an 8-byte stand-in for `moov`, then 12 bytes of data. */
const SOURCE = Buffer.from("PREFIX" + "OLD-MOOV" + "aaaabbbbcccc");

/** The stand-in `moov`: 8 bytes at offset 6. */
const MOOV = { offset: 6, size: 8 } as Atom;

/** Format an offset in two digits, so that a fake `moov` keeps its length whatever the offset. */
const two = (value: number): string => String(value).padStart(2, "0");

/** A `moov` builder that records the layouts it is asked for. */
const recorder = (build: (layout: MoovLayout) => string) => {
  const layouts: MoovLayout[] = [];
  return {
    layouts,
    buildMoov: (layout: MoovLayout): Uint8Array => {
      layouts.push(layout);
      return Buffer.from(build(layout));
    },
  };
};

it("replaces moov and builds it twice: once to measure, once with the real offsets", () => {
  const { layouts, buildMoov } = recorder(({ remap }) => `[moov:${remap(14)}:${remap(5)}]`);
  const result = assembleFile({ source: SOURCE, moov: MOOV, dataEdits: [], buildMoov });

  expect(layouts).toHaveLength(2);
  // Measuring pass: nothing moves yet.
  expect(layouts[0]?.remap(14)).toBe(14);
  expect(layouts[0]?.chapterChunkOffset).toBe(0);
  // The new moov is 3 bytes longer: the data behind it moved, the prefix did not.
  expect(Buffer.from(result).toString()).toBe("PREFIX[moov:17:5]aaaabbbbcccc");
});

it("counts the edits outside moov and tells the builder where the samples end up", () => {
  const { layouts, buildMoov } = recorder(
    ({ remap, chapterChunkOffset }) => `[${remap(14)},${remap(18)},${two(chapterChunkOffset)}]`,
  );
  // Insert three bytes in front of "bbbb" (original offset 18).
  const result = assembleFile({
    source: SOURCE,
    moov: MOOV,
    dataEdits: [{ offset: 18, oldLength: 0, bytes: Buffer.from("+++") }],
    samples: { offset: 18, oldLength: 0, newLength: 3 },
    buildMoov,
  });

  const text = Buffer.from(result).toString();
  expect(text).toBe("PREFIX[16,23,20]aaaa+++bbbbcccc");
  expect(text.indexOf("+++")).toBe(20);
  expect(text.indexOf("aaaa")).toBe(16);
  expect(text.indexOf("bbbb")).toBe(23);
  expect(layouts).toHaveLength(2);
});

it("points at the start of samples that replace existing ones", () => {
  const { buildMoov } = recorder(({ chapterChunkOffset }) => `<${chapterChunkOffset}>`);
  const result = assembleFile({
    source: SOURCE,
    moov: MOOV,
    dataEdits: [{ offset: 18, oldLength: 4, bytes: Buffer.from("NEW-ONES") }],
    samples: { offset: 18, oldLength: 4, newLength: 8 },
    buildMoov,
  });
  const text = Buffer.from(result).toString();
  expect(text).toBe("PREFIX<14>aaaaNEW-ONEScccc");
  expect(text.indexOf("NEW-ONES")).toBe(14);
});

it("goes round once more when the real offsets change the size of moov", () => {
  // Stands in for the switch from stco to co64: past a threshold the builder needs more room.
  const { layouts, buildMoov } = recorder(({ chapterChunkOffset }) =>
    chapterChunkOffset >= 10 ? `{wide:${two(chapterChunkOffset)}}` : `{${two(chapterChunkOffset)}}`,
  );
  const result = assembleFile({
    source: SOURCE,
    moov: MOOV,
    dataEdits: [{ offset: 18, oldLength: 0, bytes: Buffer.from("+") }],
    samples: { offset: 18, oldLength: 0, newLength: 1 },
    buildMoov,
  });

  // Measured narrow, placed wide (5 bytes longer), then placed again with the offset that follows.
  expect(layouts.map((layout) => layout.chapterChunkOffset)).toEqual([0, 14, 19]);
  const text = Buffer.from(result).toString();
  expect(text).toBe("PREFIX{wide:19}aaaa+bbbbcccc");
  expect(text.indexOf("+")).toBe(19);
});

it("gives up when the size of moov never settles", () => {
  let size = 1;
  const buildMoov = (): Uint8Array => {
    size += 1;
    return Buffer.alloc(size);
  };
  expect(() => assembleFile({ source: SOURCE, moov: MOOV, dataEdits: [], buildMoov })).toThrow(
    /did not settle/,
  );
});

it("carries bytes after the last atom over", () => {
  const { buildMoov } = recorder(() => "M");
  const source = Buffer.concat([SOURCE, Buffer.from("~tail")]);
  const result = assembleFile({ source, moov: MOOV, dataEdits: [], buildMoov });
  expect(Buffer.from(result).toString()).toBe("PREFIXMaaaabbbbcccc~tail");
});
