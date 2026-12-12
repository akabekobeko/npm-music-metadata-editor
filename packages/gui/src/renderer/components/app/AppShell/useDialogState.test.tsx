// @vitest-environment jsdom

import type { FormatSupportEntry, Track } from "@mme/ipc";
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { EditAction } from "@/features/edit/store";
import type { FormatSupportMap } from "@/features/spreadsheet/types";
import type { TrackRow } from "@/features/tracks/types";
import { tFor } from "../../../../shared/locales/t";
import { useDialogState } from "./useDialogState";

vi.mock("@/features/i18n/useLocale", () => ({
  useLocale: () => ({ locale: "en", t: tFor("en") }),
}));

const buildRow = (filePath: string, audioFormat: Track["audioFormat"]): TrackRow => {
  const track: Track = {
    audioFormat,
    durationMs: 1000,
    tag: {},
    pictures: [],
    chapters: [],
    additionalFields: {},
    warnings: [],
  };
  return { filePath, track, origin: track, dirty: false };
};

const entry = (format: Track["audioFormat"], supportsChapters: boolean): FormatSupportEntry => ({
  format,
  writableTagFields: [],
  supportsPictures: false,
  supportsChapters,
  supportsLyrics: false,
  supportsPictureKind: false,
  chapterFields: supportsChapters ? ["title", "url"] : [],
  firstChapterStartsAtZero: false,
});

const support: FormatSupportMap = new Map([
  ["mp3", entry("mp3", true)],
  ["wma", entry("wma", false)],
]);

const rows = [buildRow("/a.mp3", "mp3"), buildRow("/b.wma", "wma")] as const;

const renderState = () => {
  const editDispatch = vi.fn<(action: EditAction) => void>();
  const notify = vi.fn<(message: string) => void>();
  const view = renderHook(() => useDialogState({ rows, editDispatch, support, notify }), {
    wrapper: StrictMode,
  });
  return { ...view, editDispatch, notify };
};

afterEach(() => {
  cleanup();
});

it("opens the Chapters modal for a format with chapters", () => {
  const { result, notify } = renderState();
  act(() => result.current.openChapters(rows[0]));

  expect(result.current.active).toEqual({ kind: "chapters", filePath: "/a.mp3" });
  expect(result.current.activeRow).toBe(rows[0]);
  expect(result.current.chaptersContext.support).toMatchObject({
    formatName: "MP3",
    urlEditable: true,
  });
  expect(notify).not.toHaveBeenCalled();
});

it("explains instead of opening for a format without chapters", () => {
  const { result, notify } = renderState();
  act(() => result.current.openChapters(rows[1]));

  expect(result.current.active).toBeNull();
  expect(notify).toHaveBeenCalledExactlyOnceWith("WMA does not support chapters.");
});

it("applyChapters commits once under StrictMode and closes the modal", () => {
  const { result, editDispatch } = renderState();
  const chapters = [{ id: "chp1", startMs: 0, endMs: 1000, title: "Intro" }];
  act(() => result.current.openChapters(rows[0]));
  act(() => result.current.applyChapters(chapters, true));

  expect(editDispatch).toHaveBeenCalledExactlyOnceWith({
    type: "commitChapters",
    filePath: "/a.mp3",
    chapters,
    overwriteChapterPictures: true,
  });
  expect(result.current.active).toBeNull();
});

it("applyChapters does nothing while another modal, or none, is open", () => {
  const { result, editDispatch } = renderState();
  act(() => result.current.applyChapters([], false));
  expect(editDispatch).not.toHaveBeenCalled();
});
