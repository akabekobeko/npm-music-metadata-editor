// @vitest-environment jsdom

import type { ChapterInfo } from "@mme/ipc";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChapterDialogSupport } from "@/features/chapters/types";
import { tFor } from "../../../../shared/locales/t";
import { ChaptersDialog, type ChaptersDialogProps } from "./ChaptersDialog";

vi.mock("@/features/i18n/useLocale", () => ({
  useLocale: () => ({ locale: "en", t: tFor("en") }),
}));

const id3v2: ChapterDialogSupport = {
  formatName: "MP3",
  urlEditable: true,
  firstChapterStartsAtZero: false,
};
const mp4: ChapterDialogSupport = {
  formatName: "M4A",
  urlEditable: false,
  cappedCopy: { name: "Nero list", maxCount: 255 },
  firstChapterStartsAtZero: true,
};

const chapters: readonly ChapterInfo[] = [
  { id: "chp1", startMs: 0, endMs: 15_000, title: "Intro" },
  { id: "chp2", startMs: 15_000, endMs: 111_500, title: "Verse", url: "https://example.com/" },
  { id: "chp3", startMs: 111_500, endMs: 200_000, title: "Outro" },
];

type ApplyFn = ChaptersDialogProps["onApply"];

let onApply: ReturnType<typeof vi.fn<ApplyFn>>;
let onClose: ReturnType<typeof vi.fn<() => void>>;
let onNotify: ReturnType<typeof vi.fn<(message: string) => void>>;
let saveFile: ReturnType<typeof vi.fn>;
let writeBytes: ReturnType<typeof vi.fn>;

beforeEach(() => {
  onApply = vi.fn<ApplyFn>();
  onClose = vi.fn<() => void>();
  onNotify = vi.fn<(message: string) => void>();
  saveFile = vi.fn(async () => ({ ok: true, value: { filePath: "/out/book.chapters.txt" } }));
  writeBytes = vi.fn(async () => ({ ok: true, value: undefined }));
  Object.defineProperty(window, "mme", {
    configurable: true,
    value: { dialog: { saveFile }, file: { writeBytes } },
  });
});

afterEach(() => {
  cleanup();
});

const renderDialog = (props: Partial<ChaptersDialogProps> = {}) =>
  render(
    <ChaptersDialog
      filePath="/music/book.m4b"
      initialChapters={chapters}
      durationMs={200_000}
      support={id3v2}
      hasChapterPictures={false}
      initialOverwritePictures={false}
      onApply={onApply}
      onClose={onClose}
      onNotify={onNotify}
      {...props}
    />,
  );

const startInputs = (): HTMLInputElement[] => screen.getAllByLabelText("Chapter start time");
const titleInputs = (): HTMLInputElement[] => screen.getAllByLabelText("Chapter title");
const urlInputs = (): HTMLInputElement[] => screen.getAllByLabelText("Chapter URL");
const starts = (): string[] => startInputs().map((input) => input.value);
const titles = (): string[] => titleInputs().map((input) => input.value);
const applyButton = (): HTMLButtonElement => screen.getByRole("button", { name: "Apply" });

/** Type into a start cell and move focus away, as the user would. */
const commitStart = (index: number, value: string): void => {
  const input = startInputs()[index] as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};

/** Pick a file in the hidden input behind the Import button. */
const importText = (text: string): void => {
  const file = new File([text], "chapters.txt", { type: "text/plain" });
  fireEvent.change(screen.getByTestId("chapter-text-input"), { target: { files: [file] } });
};

it("lists the chapters in start order with the file name and the count", () => {
  renderDialog();
  expect(screen.getByText("book.m4b")).toBeTruthy();
  expect(screen.getByText("3 chapters")).toBeTruthy();
  expect(starts()).toEqual(["00:00:00.000", "00:00:15.000", "00:01:51.500"]);
  expect(titles()).toEqual(["Intro", "Verse", "Outro"]);
  expect(urlInputs().map((input) => input.value)).toEqual(["", "https://example.com/", ""]);
});

it("shows an empty state and a singular count", () => {
  renderDialog({ initialChapters: [] });
  expect(screen.getByText("No chapters.")).toBeTruthy();
  expect(screen.getByText("0 chapters")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
  expect(screen.getByText("1 chapter")).toBeTruthy();
  expect(starts()).toEqual(["00:00:00.000"]);
});

it("Add appends a row one second after the last chapter", () => {
  renderDialog();
  fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
  expect(starts()).toEqual(["00:00:00.000", "00:00:15.000", "00:01:51.500", "00:01:52.500"]);
  expect(titles()[3]).toBe("");
});

it("removes the row whose × is clicked", () => {
  renderDialog();
  fireEvent.click(screen.getAllByRole("button", { name: "Remove chapter" })[1] as HTMLElement);
  expect(titles()).toEqual(["Intro", "Outro"]);
  expect(screen.getByText("2 chapters")).toBeTruthy();
});

it("reformats a committed start and re-sorts the rows", () => {
  renderDialog();
  commitStart(0, "2:30");
  expect(starts()).toEqual(["00:00:15.000", "00:01:51.500", "00:02:30.000"]);
  expect(titles()).toEqual(["Verse", "Outro", "Intro"]);
});

it("marks a start that cannot be read and clears the mark on the next edit", () => {
  renderDialog();
  commitStart(1, "soon");
  expect(startInputs()[1]?.getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByRole("alert").textContent).toContain("Enter the start as a time");

  fireEvent.change(startInputs()[1] as HTMLInputElement, { target: { value: "0:20" } });
  expect(startInputs()[1]?.getAttribute("aria-invalid")).toBe("false");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("applies the edited chapters, keeping ids and filling in the rest", () => {
  renderDialog();
  fireEvent.change(titleInputs()[0] as HTMLInputElement, { target: { value: "Opening" } });
  fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
  fireEvent.change(titleInputs()[3] as HTMLInputElement, { target: { value: "Credits" } });
  fireEvent.click(applyButton());

  expect(onApply).toHaveBeenCalledTimes(1);
  expect(onApply).toHaveBeenCalledWith(
    [
      { id: "chp1", startMs: 0, endMs: 15_000, title: "Opening" },
      { id: "chp2", startMs: 15_000, endMs: 111_500, title: "Verse", url: "https://example.com/" },
      { id: "chp3", startMs: 111_500, endMs: 112_500, title: "Outro" },
      { id: "chp4", startMs: 112_500, endMs: 200_000, title: "Credits" },
    ],
    false,
  );
});

it("applies an untouched list as the chapters it was opened with", () => {
  renderDialog();
  fireEvent.click(applyButton());
  expect(onApply).toHaveBeenCalledWith(chapters, false);
});

it("applies an untouched list that the file stores out of start order as it is", () => {
  const unordered: readonly ChapterInfo[] = [
    { id: "b", startMs: 15_000, endMs: 30_000, title: "Second" },
    { id: "a", startMs: 0, endMs: 15_000, title: "First" },
  ];
  renderDialog({ initialChapters: unordered });
  expect(titles()).toEqual(["First", "Second"]);

  fireEvent.click(applyButton());
  expect(onApply.mock.calls[0]?.[0]).toBe(unordered);
});

it("rebuilds a list stored out of start order once a row is edited", () => {
  const unordered: readonly ChapterInfo[] = [
    { id: "b", startMs: 15_000, endMs: 30_000, title: "Second" },
    { id: "a", startMs: 0, endMs: 15_000, title: "First" },
  ];
  renderDialog({ initialChapters: unordered });
  fireEvent.change(titleInputs()[0] as HTMLInputElement, { target: { value: "Opening" } });
  fireEvent.click(applyButton());

  expect(onApply.mock.calls[0]?.[0]).toEqual([
    { id: "a", startMs: 0, endMs: 15_000, title: "Opening" },
    { id: "b", startMs: 15_000, endMs: 30_000, title: "Second" },
  ]);
});

it("stops Apply and highlights the rows that share a start", () => {
  renderDialog();
  commitStart(2, "0:15");
  fireEvent.click(applyButton());

  expect(onApply).not.toHaveBeenCalled();
  expect(startInputs().map((input) => input.getAttribute("aria-invalid"))).toEqual([
    "false",
    "true",
    "true",
  ]);
  expect(screen.getByRole("alert").textContent).toContain("start at the same time");
});

it("stops Apply for a chapter that starts at or past the end of the track", () => {
  renderDialog();
  commitStart(2, "3:20");
  fireEvent.click(applyButton());

  expect(onApply).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("before the end of the track (3:20)");
});

it("stops Apply when a start cannot be read, without leaving the cell first", () => {
  renderDialog();
  fireEvent.change(startInputs()[0] as HTMLInputElement, { target: { value: "x" } });
  fireEvent.click(applyButton());
  expect(onApply).not.toHaveBeenCalled();
  expect(startInputs().some((input) => input.getAttribute("aria-invalid") === "true")).toBe(true);
});

it("stops Apply above 1,000 chapters", () => {
  const many: ChapterInfo[] = Array.from({ length: 1001 }, (_, index) => ({
    id: `c${index}`,
    startMs: index * 10,
    endMs: (index + 1) * 10,
  }));
  renderDialog({ initialChapters: many, durationMs: undefined });
  fireEvent.click(applyButton());

  expect(onApply).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("at most 1000 chapters (1001 now)");
});

it("disables the whole URL column for a format without chapter URLs", () => {
  renderDialog({ support: mp4 });
  expect(urlInputs().every((input) => input.disabled)).toBe(true);
});

it("keeps the URL column editable for a format with chapter URLs", () => {
  renderDialog();
  expect(urlInputs().every((input) => !input.disabled)).toBe(true);
  fireEvent.change(urlInputs()[0] as HTMLInputElement, { target: { value: "https://a.example/" } });
  fireEvent.click(applyButton());
  expect(onApply.mock.calls[0]?.[0][0]).toMatchObject({ url: "https://a.example/" });
});

it("notes, without blocking, a first chapter that does not start at zero on MP4", () => {
  renderDialog({ support: mp4 });
  expect(screen.queryByText(/cover the track from 0:00/)).toBeNull();
  commitStart(0, "0:05");
  expect(screen.getByText(/cover the track from 0:00/)).toBeTruthy();
  fireEvent.click(applyButton());
  expect(onApply).toHaveBeenCalledTimes(1);
});

it("notes the chapters past the limit of the Nero list", () => {
  const many: ChapterInfo[] = Array.from({ length: 256 }, (_, index) => ({
    id: `c${index}`,
    startMs: index * 10,
    endMs: (index + 1) * 10,
  }));
  renderDialog({ initialChapters: many, support: mp4, durationMs: undefined });
  expect(screen.getByText(/only the first 255 chapters in its Nero list/)).toBeTruthy();
});

it("warns that a hierarchy is replaced by the flat list, and applies the leaves", () => {
  const nested: readonly ChapterInfo[] = [
    {
      id: "part1",
      startMs: 0,
      endMs: 2000,
      title: "Part 1",
      subChapters: [
        { id: "a", startMs: 0, endMs: 1000, title: "A" },
        { id: "b", startMs: 1000, endMs: 2000, title: "B" },
      ],
    },
  ];
  renderDialog({ initialChapters: nested });
  expect(screen.getByText(/nested chapters/)).toBeTruthy();
  expect(titles()).toEqual(["A", "B"]);

  fireEvent.click(applyButton());
  expect(onApply).toHaveBeenCalledWith(
    [
      { id: "a", startMs: 0, endMs: 1000, title: "A" },
      { id: "b", startMs: 1000, endMs: 2000, title: "B" },
    ],
    false,
  );
});

it("closes without applying on Cancel", () => {
  renderDialog();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onApply).not.toHaveBeenCalled();
});

it("shows no chapter-picture checkbox for a file without chapter pictures", () => {
  renderDialog({ support: mp4 });
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(applyButton().disabled).toBe(false);
});

it("keeps Apply disabled until the removal of chapter pictures is allowed", () => {
  renderDialog({ support: mp4, hasChapterPictures: true });
  const checkbox = screen.getByRole("checkbox", {
    name: "Remove the existing chapter pictures and overwrite",
  }) as HTMLInputElement;
  expect(checkbox.checked).toBe(false);
  expect(screen.getByText(/This file has chapter pictures/)).toBeTruthy();
  expect(applyButton().disabled).toBe(true);

  fireEvent.change(titleInputs()[0] as HTMLInputElement, { target: { value: "Opening" } });
  expect(titles()[0]).toBe("Opening");
  fireEvent.click(applyButton());
  expect(onApply).not.toHaveBeenCalled();

  fireEvent.click(checkbox);
  expect(applyButton().disabled).toBe(false);
  fireEvent.click(applyButton());
  expect(onApply).toHaveBeenCalledTimes(1);
  expect(onApply.mock.calls[0]?.[1]).toBe(true);
});

it("starts with the checkbox ticked for a row that already allowed the removal", () => {
  renderDialog({ support: mp4, hasChapterPictures: true, initialOverwritePictures: true });
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  expect(applyButton().disabled).toBe(false);
});

it("Import replaces the list with the chapters of the text file", async () => {
  renderDialog();
  importText("# book\n00:00:00.000 Opening\n00:00:40 Middle\n\n01:00 \n");

  await waitFor(() => expect(titles()).toEqual(["Opening", "Middle", ""]));
  expect(starts()).toEqual(["00:00:00.000", "00:00:40.000", "00:01:00.000"]);
  expect(onNotify).toHaveBeenCalledWith("Imported 3 chapters.");

  fireEvent.click(applyButton());
  expect(onApply.mock.calls[0]?.[0]).toEqual([
    { id: "chp1", startMs: 0, endMs: 40_000, title: "Opening" },
    { id: "chp2", startMs: 40_000, endMs: 60_000, title: "Middle" },
    { id: "chp3", startMs: 60_000, endMs: 200_000 },
  ]);
});

it("Import reports the line that does not start with a time and keeps the list", async () => {
  renderDialog();
  importText("00:00:00 Opening\nMiddle 00:40\n");

  await waitFor(() =>
    expect(onNotify).toHaveBeenCalledWith("Import failed: line 2 does not start with a time"),
  );
  expect(titles()).toEqual(["Intro", "Verse", "Outro"]);
});

it("Export writes the current list as timed text", async () => {
  renderDialog();
  fireEvent.change(titleInputs()[0] as HTMLInputElement, { target: { value: "Opening" } });
  fireEvent.click(screen.getByRole("button", { name: "Export…" }));

  await waitFor(() => expect(writeBytes).toHaveBeenCalledTimes(1));
  expect(saveFile).toHaveBeenCalledWith({
    defaultFileName: "book.chapters.txt",
    filters: [{ name: "Text", extensions: ["txt"] }],
  });
  const request = writeBytes.mock.calls[0]?.[0] as { filePath: string; bytes: Uint8Array };
  expect(request.filePath).toBe("/out/book.chapters.txt");
  expect(new TextDecoder().decode(request.bytes)).toBe(
    "00:00:00.000 Opening\n00:00:15.000 Verse\n00:01:51.500 Outro\n",
  );
  expect(onNotify).toHaveBeenCalledWith("Exported chapters to book.chapters.txt");
});

it("Export writes nothing when the save dialog is cancelled", async () => {
  saveFile.mockResolvedValueOnce({ ok: true, value: null });
  renderDialog();
  fireEvent.click(screen.getByRole("button", { name: "Export…" }));

  await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));
  expect(writeBytes).not.toHaveBeenCalled();
});

it("Export refuses an empty list and a list with an unreadable start", async () => {
  const view = renderDialog({ initialChapters: [] });
  fireEvent.click(screen.getByRole("button", { name: "Export…" }));
  await waitFor(() =>
    expect(onNotify).toHaveBeenCalledWith("Nothing to export — add at least one chapter."),
  );
  view.unmount();

  renderDialog();
  fireEvent.change(startInputs()[0] as HTMLInputElement, { target: { value: "x" } });
  fireEvent.click(screen.getByRole("button", { name: "Export…" }));
  await waitFor(() =>
    expect(onNotify).toHaveBeenCalledWith(
      "Fix the start times that cannot be read before exporting.",
    ),
  );
  expect(saveFile).not.toHaveBeenCalled();
});

it("an exported list imports back to the same times and titles", async () => {
  renderDialog();
  fireEvent.click(screen.getByRole("button", { name: "Export…" }));
  await waitFor(() => expect(writeBytes).toHaveBeenCalledTimes(1));
  const request = writeBytes.mock.calls[0]?.[0] as { bytes: Uint8Array };
  const before = { starts: starts(), titles: titles() };

  fireEvent.click(screen.getAllByRole("button", { name: "Remove chapter" })[0] as HTMLElement);
  importText(new TextDecoder().decode(request.bytes));
  await waitFor(() => expect(titles()).toEqual(before.titles));
  expect(starts()).toEqual(before.starts);
});
