# Compatibility check scripts

Scripts here check that files written by this library are readable by tools outside the project. They need external tools, so they are not part of `pnpm test`.

## MP4 chapters

```bash
pnpm compat:mp4
```

Requires `ffmpeg` and `ffprobe` on `PATH`. Set the `FFMPEG` / `FFPROBE` environment variables to use binaries elsewhere.

The script encodes 60 seconds of AAC with ffmpeg in seven variants, writes chapters with `writeMetadata`, and checks every output:

| Source | Steps |
| --- | --- |
| No chapters: `moov` last / first, each as `.m4a` and `.m4b` | add, replace, remove |
| Chapters written by ffmpeg: both formats (`.m4a`), QuickTime only (`.m4a`), both with `moov` first (`.m4b`) | replace, remove |

| Check | What it compares |
| --- | --- |
| `ffprobe -show_chapters` | Count, start time and title match what was written. ffprobe must not report an error |
| ffprobe, QuickTime track only | Same, plus end time, on a copy whose `chpl` is hidden |
| ffprobe, Nero `chpl` only | Count, start time and title, on a copy whose `tref` / `chap` is hidden |
| `readMetadata` | Start time, end time and title |
| Audio | The PCM that ffmpeg decodes to the end has the same MD5 as the source |

The exit code is 1 when any check fails. The same script runs in CI (`.github/workflows/compat.yml`) on changes under `packages/core/`.

### Checking with player apps

Pass `--out` to keep the generated files, then open the `*.add.*` / `*.replace.*` / `*.remove.*` files in a player:

```bash
pnpm compat:mp4 --out <dir>
```

Look at the chapter list, jump to each chapter, and play to the end. Apps to check and the results so far are recorded in `docs/specs/v1.3/architecture/mp4-write.md`.
