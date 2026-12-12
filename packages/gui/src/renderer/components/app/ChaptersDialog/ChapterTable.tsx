import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ChapterDraftRow, ChapterRowError } from "@/features/chapters/types";
import { useLocale } from "@/features/i18n/useLocale";
import { cn } from "@/libs/utils";

/** Props for {@link ChapterTable}. */
export type ChapterTableProps = {
  /** Rows in start-time order. */
  readonly rows: readonly ChapterDraftRow[];
  /** Errors keyed by row `key`; a row with an error is highlighted. */
  readonly rowErrors: ReadonlyMap<string, ChapterRowError>;
  /** Whether the URL column accepts input. */
  readonly urlEditable: boolean;
  /** Update the text of a row's start cell. */
  readonly onStartChange: (key: string, value: string) => void;
  /** Read a row's start cell (fired when it loses focus). */
  readonly onStartCommit: (key: string) => void;
  /** Update a row's title. */
  readonly onTitleChange: (key: string, value: string) => void;
  /** Update a row's URL. */
  readonly onUrlChange: (key: string, value: string) => void;
  /** Remove a row. */
  readonly onRemove: (key: string) => void;
};

/**
 * Editable chapter list of the Chapters dialog.
 *
 * One row per chapter: a running number (not the chapter `id`), the start
 * time, the title and the URL, plus a remove button. There is no end-time
 * column — a chapter ends where the next one starts. The URL column is
 * disabled as a whole for formats that cannot store one. The list scrolls
 * inside the dialog when it grows; it is not virtualized.
 *
 * @returns The table markup.
 */
export function ChapterTable({
  rows,
  rowErrors,
  urlEditable,
  onStartChange,
  onStartCommit,
  onTitleChange,
  onUrlChange,
  onRemove,
}: ChapterTableProps) {
  const { t } = useLocale();

  return (
    <div className="max-h-[50vh] overflow-y-auto rounded-md border">
      <table className="w-full table-fixed text-sm">
        <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground">
          <tr>
            <th className="w-10 px-2 py-1 text-right font-medium">{t("chapters.column.number")}</th>
            <th className="w-36 px-2 py-1 text-left font-medium">{t("chapters.column.start")}</th>
            <th className="px-2 py-1 text-left font-medium">{t("chapters.column.title")}</th>
            <th
              className={cn("px-2 py-1 text-left font-medium", !urlEditable && "opacity-50")}
              title={urlEditable ? undefined : t("chapters.urlUnsupported")}
            >
              {t("chapters.column.url")}
            </th>
            <th className="w-12" />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={5} className="px-2 py-3 text-center text-xs text-muted-foreground">
                {t("chapters.none")}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => {
              const error = rowErrors.get(row.key);
              return (
                <tr
                  key={row.key}
                  className={cn("border-t", error !== undefined && "bg-destructive/10")}
                  data-invalid={error !== undefined ? "true" : undefined}
                >
                  <td className="px-2 py-1 text-right text-xs text-muted-foreground tabular-nums">
                    {index + 1}
                  </td>
                  <td className="px-2 py-1">
                    <Input
                      value={row.start}
                      onChange={(event) => onStartChange(row.key, event.target.value)}
                      onBlur={() => onStartCommit(row.key)}
                      aria-invalid={error !== undefined}
                      title={error === undefined ? undefined : t(`chapters.error.${error}`)}
                      placeholder="00:00:00.000"
                      aria-label={t("chapters.startAria")}
                      className="tabular-nums"
                    />
                  </td>
                  <td className="px-2 py-1">
                    <Input
                      value={row.title}
                      onChange={(event) => onTitleChange(row.key, event.target.value)}
                      aria-label={t("chapters.titleAria")}
                    />
                  </td>
                  <td className="px-2 py-1">
                    <Input
                      value={row.url}
                      onChange={(event) => onUrlChange(row.key, event.target.value)}
                      disabled={!urlEditable}
                      aria-label={t("chapters.urlAria")}
                    />
                  </td>
                  <td className="px-2 py-1 text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onRemove(row.key)}
                      aria-label={t("chapters.remove")}
                    >
                      ✕
                    </Button>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
