import type { TrackRow } from "./types.js";

/**
 * Merge a newly-loaded batch of rows into an existing snapshot, keyed by
 * absolute file path with last-write-wins semantics.
 *
 * Rows that exist in `existing` but not in `incoming` are preserved; rows
 * that appear in both are replaced by the `incoming` copy. Insertion order
 * follows `existing` first, then any `incoming` rows whose path was not
 * already present.
 *
 * The tracks and edit reducers both use this projection, each merging into
 * its own current rows. The edit reducer keeps unsaved changes on paths
 * outside the incoming load batch.
 *
 * @param existing - Rows already in the store.
 * @param incoming - Rows from one IPC `loadMany` round-trip.
 * @returns Merged row list.
 */
export const mergeRowsByPath = (
  existing: readonly TrackRow[],
  incoming: readonly TrackRow[],
): readonly TrackRow[] => {
  const rowsByPath = new Map<string, TrackRow>(existing.map((row) => [row.filePath, row]));
  for (const row of incoming) {
    rowsByPath.set(row.filePath, row);
  }

  return [...rowsByPath.values()];
};
