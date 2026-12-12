import { type ChangeEvent, useRef } from "react";

import { Button } from "@/components/ui/button";
import { parseChaptersText } from "@/features/chapters/parseChaptersText";
import type { ChapterTextEntry } from "@/features/chapters/types";
import { useLocale } from "@/features/i18n/useLocale";

/** Props for {@link ChapterTextImportButton}. */
export type ChapterTextImportButtonProps = {
  /** Receive the chapters parsed from the chosen file. */
  readonly onImport: (entries: readonly ChapterTextEntry[]) => void;
  /** Surface a user-facing error message (toast). */
  readonly onError: (message: string) => void;
};

/**
 * `Import…` button of the Chapters dialog.
 *
 * Works like the LRC import of the Lyrics dialog: a hidden
 * `<input type="file">` opens the system file dialog, and the Renderer reads
 * only the file the user picked there (`File.text()`), never a path of its
 * own choosing. The text goes through {@link parseChaptersText}; a line that
 * does not start with a time is reported with its number and nothing is
 * imported.
 *
 * @returns The button markup plus the hidden input.
 */
export function ChapterTextImportButton({ onImport, onError }: ChapterTextImportButtonProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { t } = useLocale();

  const handleChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) {
      return;
    }

    try {
      const parsed = parseChaptersText(await file.text());
      if (parsed.ok) {
        onImport(parsed.entries);
      } else {
        onError(
          t("chapters.importFailed", {
            message: t("chapters.importInvalidLine", { line: parsed.line }),
          }),
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      onError(t("chapters.importFailed", { message }));
    }
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
        {t("chapters.import")}
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept=".txt,text/plain"
        hidden
        onChange={handleChange}
        data-testid="chapter-text-input"
      />
    </>
  );
}
