// @vitest-environment jsdom

import type { Track } from "@mme/ipc";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { defaultSettings } from "@/features/settings/defaults";
import { SettingsProvider } from "@/features/settings/store";
import { useAppShell } from "./useAppShell";

const fileA = "/a.mp3";
const fileB = "/b.mp3";

const buildTrack = (title: string): Track => ({
  audioFormat: "mp3",
  durationMs: 1000,
  tag: { title },
  pictures: [],
  chapters: [],
  additionalFields: {},
  warnings: [],
});

const setup = (openBatches: readonly (readonly string[])[]) => {
  const batches = [...openBatches];
  const files = new Map([
    [fileA, buildTrack("A")],
    [fileB, buildTrack("B")],
  ]);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal("mme", {
    dialog: {
      openFiles: async () => ({ ok: true, value: batches.shift() ?? [] }),
    },
    track: {
      loadMany: async ({ filePaths }: { filePaths: readonly string[] }) => ({
        ok: true,
        value: filePaths.map((filePath) => ({
          filePath,
          result: { ok: true, value: files.get(filePath) },
        })),
      }),
      save: async ({ filePath, tag }: { filePath: string; tag: Track["tag"] }) => {
        if (filePath === fileB) {
          return { ok: false, error: { name: "WriteError", message: "Could not save B" } };
        }
        const track = files.get(fileA);
        if (track) {
          files.set(fileA, { ...track, tag });
        }
        return { ok: true, value: undefined };
      },
    },
    settings: {
      get: async () => ({ ok: true, value: defaultSettings }),
      set: async () => ({ ok: true, value: defaultSettings }),
    },
    formatSupport: { list: async () => ({ ok: true, value: [] }) },
    fatal: { onError: () => () => undefined, report: vi.fn() },
    log: { forward: vi.fn() },
    menu: { onAction: () => () => undefined, setState: vi.fn() },
  });
  return renderHook(useAppShell, { wrapper: SettingsProvider }).result;
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("keeps an unsaved track edit when another file is opened", async () => {
  const model = setup([[fileA], [fileB]]);
  await act(async () => await model.current.onOpenFiles());

  const a = model.current.rows[0];
  if (!a) {
    throw new Error("File A did not load");
  }
  act(() => model.current.grid.onCommit({ row: a, field: "title", value: "Edited A" }));

  await act(async () => await model.current.onOpenFiles());

  expect(model.current.rows.map((row) => row.filePath)).toEqual([fileA, fileB]);
  expect(model.current.rows[0]).toMatchObject({
    dirty: true,
    origin: { tag: { title: "A" } },
    track: { tag: { title: "Edited A" } },
  });
});

it("keeps the failed row's edit and error after reloading a successful save", async () => {
  const model = setup([[fileA, fileB]]);
  await act(async () => await model.current.onOpenFiles());
  const [a, b] = model.current.rows;
  if (!a || !b) {
    throw new Error("Both files should load");
  }
  act(() => {
    model.current.grid.onCommit({ row: a, field: "title", value: "Saved A" });
    model.current.grid.onCommit({ row: b, field: "title", value: "Unsaved B" });
  });

  await act(async () => await model.current.save.saveAll());

  expect(model.current.dirtyCount).toBe(1);
  expect(model.current.rows[0]).toMatchObject({
    dirty: false,
    origin: { tag: { title: "Saved A" } },
    track: { tag: { title: "Saved A" } },
  });
  expect(model.current.rows[1]).toMatchObject({
    dirty: true,
    origin: { tag: { title: "B" } },
    track: { tag: { title: "Unsaved B" } },
    saveError: { message: "Could not save B" },
  });
});
