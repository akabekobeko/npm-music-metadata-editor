import { Button } from "@/components/ui/button";
import { formatChaptersText } from "@/features/chapters/formatChaptersText";
import type { ChapterTextEntry } from "@/features/chapters/types";
import { useLocale } from "@/features/i18n/useLocale";
import { basename } from "@/libs/basename";

/** Props for {@link ChapterTextExportButton}. */
export type ChapterTextExportButtonProps = {
  /** Suggested file name pre-filled into the save dialog. */
  readonly defaultName: string;
  /** Chapters to write, or `null` while a start time cannot be read. */
  readonly entries: readonly ChapterTextEntry[] | null;
  /** Surface a user-facing error message (toast). */
  readonly onError: (message: string) => void;
  /** Surface a user-facing success message (toast). */
  readonly onSuccess: (message: string) => void;
};

/**
 * `Export…` button of the Chapters dialog.
 *
 * Writes the current list as timed text through `mme:dialog:saveFile` and
 * `mme:file:writeBytes`, the same sidecar-file path the LRC export uses: the
 * destination is the one the user picks in Main's save dialog. Only the start
 * time and the title are written.
 *
 * @returns The button markup.
 */
export function ChapterTextExportButton({
  defaultName,
  entries,
  onError,
  onSuccess,
}: ChapterTextExportButtonProps) {
  const { t } = useLocale();
  const handleClick = async (): Promise<void> => {
    if (entries === null) {
      onError(t("chapters.exportInvalid"));
      return;
    }

    if (entries.length === 0) {
      onError(t("chapters.exportEmpty"));
      return;
    }

    const dialog = await window.mme.dialog.saveFile({
      defaultFileName: defaultName,
      filters: [{ name: "Text", extensions: ["txt"] }],
    });
    if (!dialog.ok) {
      onError(t("chapters.saveDialogFailed", { message: dialog.error.message }));
      return;
    }

    if (dialog.value === null) {
      return;
    }

    const bytes = new TextEncoder().encode(formatChaptersText(entries));
    const write = await window.mme.file.writeBytes({ filePath: dialog.value.filePath, bytes });
    if (!write.ok) {
      onError(t("chapters.exportFailed", { message: write.error.message }));
      return;
    }

    onSuccess(t("chapters.exportedTo", { fileName: basename(dialog.value.filePath) }));
  };

  return (
    <Button type="button" variant="outline" size="sm" onClick={handleClick}>
      {t("chapters.export")}
    </Button>
  );
}
