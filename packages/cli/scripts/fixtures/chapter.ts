import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Directory of this script (`packages/cli/scripts/fixtures/`). */
const HERE = dirname(fileURLToPath(import.meta.url));

/** Fixture tree of the core package, the source of the copies. */
const CORE_FIXTURES_DIR = resolve(HERE, "../../../core/tests/fixtures");

/** Fixture tree of the CLI package (`packages/cli/tests/fixtures/`). */
const CLI_FIXTURES_DIR = resolve(HERE, "../../tests/fixtures");

/**
 * Fixtures the `mme chapter` end-to-end tests need beyond MP3, as paths
 * relative to both fixture trees.
 *
 * These are container files core's generators (`packages/core/scripts/fixtures/`)
 * build byte by byte. Rebuilding them here would duplicate those generators,
 * so this script copies their output instead; the tests themselves only read
 * the CLI's own tree. Run core's `fixtures:*` scripts first when a source
 * fixture changes.
 */
const FIXTURES: readonly string[] = [
  "mp4/basic.m4a",
  "mp4/chapters-quicktime-pictures.m4a",
  "flac/basic.flac",
  "ogg/vorbis-basic.ogg",
  "ogg/opus-basic.opus",
  "wma/content-only.wma",
  "ape/basic.ape",
];

for (const relativePath of FIXTURES) {
  const target = join(CLI_FIXTURES_DIR, relativePath);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(join(CORE_FIXTURES_DIR, relativePath), target);
  console.log(`copied ${relativePath}`);
}
