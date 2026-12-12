// @vitest-environment jsdom

import type { ChapterInfo, Track } from "@mme/ipc";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { TrackRow } from "@/features/tracks/types";
import { ChaptersSummaryCell } from "./ChaptersSummaryCell";

const buildRow = (chapters: readonly ChapterInfo[]): TrackRow => {
  const track: Track = {
    audioFormat: "mp3",
    durationMs: 1000,
    tag: {},
    pictures: [],
    chapters,
    additionalFields: {},
    warnings: [],
  };
  return { filePath: "/a.mp3", track, origin: track, dirty: false };
};

const twoChapters: readonly ChapterInfo[] = [
  { id: "chp1", startMs: 0, endMs: 500 },
  { id: "chp2", startMs: 500, endMs: 1000 },
];

afterEach(() => {
  cleanup();
});

it("shows the chapter count, and nothing for no chapters", () => {
  const view = render(<ChaptersSummaryCell row={buildRow(twoChapters)} onOpen={() => {}} />);
  expect(screen.getByRole("button").textContent).toBe("2");
  view.unmount();

  render(<ChaptersSummaryCell row={buildRow([])} onOpen={() => {}} />);
  expect(screen.getByRole("button").textContent).toBe("");
});

it("opens on double-click", () => {
  const onOpen = vi.fn();
  const row = buildRow(twoChapters);
  render(<ChaptersSummaryCell row={row} onOpen={onOpen} />);
  fireEvent.doubleClick(screen.getByRole("button"));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(row);
});

it.each(["Enter", " "])("opens on %j without passing the key on to the document", (key) => {
  const onOpen = vi.fn();
  const onDocumentKeyDown = vi.fn();
  document.addEventListener("keydown", onDocumentKeyDown);
  render(<ChaptersSummaryCell row={buildRow(twoChapters)} onOpen={onOpen} />);

  const notPrevented = fireEvent.keyDown(screen.getByRole("button"), { key });
  document.removeEventListener("keydown", onDocumentKeyDown);

  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(notPrevented).toBe(false);
  expect(onDocumentKeyDown).not.toHaveBeenCalled();
});

it("leaves other keys to the document", () => {
  const onOpen = vi.fn();
  const onDocumentKeyDown = vi.fn();
  document.addEventListener("keydown", onDocumentKeyDown);
  render(<ChaptersSummaryCell row={buildRow(twoChapters)} onOpen={onOpen} />);

  fireEvent.keyDown(screen.getByRole("button"), { key: "v", metaKey: true });
  document.removeEventListener("keydown", onDocumentKeyDown);

  expect(onOpen).not.toHaveBeenCalled();
  expect(onDocumentKeyDown).toHaveBeenCalledTimes(1);
});

it("still reports the gesture when disabled, so the host can explain why", () => {
  const onOpen = vi.fn();
  render(<ChaptersSummaryCell row={buildRow([])} disabled onOpen={onOpen} />);
  const button = screen.getByRole("button") as HTMLButtonElement;

  expect(button.disabled).toBe(false);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  fireEvent.doubleClick(button);
  fireEvent.keyDown(button, { key: "Enter" });
  expect(onOpen).toHaveBeenCalledTimes(2);
});
