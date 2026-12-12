# @akabeko/music-metadata-editor

[![Test](https://github.com/akabekobeko/npm-music-metadata-editor/actions/workflows/test.yml/badge.svg)](https://github.com/akabekobeko/npm-music-metadata-editor/actions/workflows/test.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

日本語 / [English](README.md)

音楽ファイルのメタデータを読み書きする Node.js + TypeScript 製ライブラリです。クラスを使わない関数中心の API として設計されており、ESM と Node.js 24+ をファースト クラスでサポートします。

## 対応コンテナ / タグ形式:

| コンテナ | 読み込み | 書き込み | 補足 |
| --- | --- | --- | --- |
| MP3 | ✓ | ✓ | ID3v2.3 / 2.4 + APE Tag + ID3v1 |
| FLAC | ✓ | ✓ | Vorbis Comment + PICTURE block |
| MP4 / M4A / M4B | ✓ | ✓ | iTunes 形式の atom (`moov/udta/meta/ilst`) |
| OGG | ✓ | ✓ | Vorbis / Opus comment header |
| APE | ✓ | ✓ | Monkey's Audio + APE Tag v1/v2 |
| WAV (RIFF) | ✓ | ✓ | LIST INFO + BEXT + ID3 chunk |
| AIFF | ✓ | ✓ | ネイティブ annotation chunk + ID3 chunk |
| WMA / ASF | ✓ | ✓ | Content Description + Extended Content |

## インストール

```sh
pnpm add @akabeko/music-metadata-editor
# あるいは: npm install @akabeko/music-metadata-editor
```

Node.js 24 以降が必要です。

## クイック スタート

### トラックの読み込み

`loadTrack` はファイル パス (`string`) と読み込み済みのバイト列 (`Uint8Array`) に対応しています。返される `Track` は Plain Object です。

```ts
import { loadTrack } from "@akabeko/music-metadata-editor";

const track = await loadTrack("./song.mp3");
console.log(track.audioFormat);   // "mp3"
console.log(track.tag.title);     // "Hello"
console.log(track.tag.artist);    // "akabeko"
console.log(track.durationMs);    // 215000 (取得できない場合は `undefined`)
console.log(track.pictures.length);
```

`durationMs` は音声データから算出される、読み取り専用フィールドです。reader が sample 数 / サンプル レート / bitrate などから計算し、`saveTrack` でファイルへ書き戻されることはありません (次回読み込み時に再計算されます)。

ソース側に必要な値が無い場合 (音声フレームを持たないフィクスチャなど) は `undefined` になります。

> **MP3 の注意点**:
> CBR (固定ビット レート) ストリームにのみ対応します。
> VBR (Xing / Info / VBRI ヘッダを伴う可変ビット レート) は解析せず、VBR で符号化された MP3 では CBR ベースの近似値とします。そのため実際の再生時間と一致しないことがあります。

### 編集したトラックの保存

```ts
import { loadTrack, saveTrack } from "@akabeko/music-metadata-editor";

const track = await loadTrack("./song.mp3");
const edited = {
  ...track,
  tag: { ...track.tag, title: "新しいタイトル", artist: "新しいアーティスト" },
};

// 元のファイルを上書き保存
await saveTrack(edited, { source: "./song.mp3" });

// 別のパスへ書き出すこともできる
await saveTrack(edited, { source: "./song.mp3", outputPath: "./out.mp3" });

// ファイル更新せず、バイト列だけ再構築する場合
const bytes = await saveTrack(edited, { source: await readFile("./song.mp3") });
```

### フィールドの削除

`Track.tag` (および `WriteOptions.tag`) の各フィールドは 3 つの状態を取ります:

| 値 | 効果 |
| --- | --- |
| `undefined` (またはキーなし) | ファイルに保存済みの値を保持 |
| `null` | フィールドをファイルから削除 |
| `""` (文字列フィールドのみ) | `null` と同じ。後方互換のために維持 |

`year` / `bpm` / `rating` / `trackNumber` などの数値フィールドを削除する手段は `null` だけです:

```ts
const edited = {
  ...track,
  tag: { ...track.tag, bpm: null, comment: null },
};

await saveTrack(edited, { source: "./song.flac" });
// (await loadTrack("./song.flac")).tag.bpm === undefined
```

`saveTrack` は `SavableTrack` (`tag` に `null` を含められる `Track`) を受け取るため、読み込んだトラックをスプレッドしてフィールドに `null` を設定するだけで型チェックが通ります。複数フィールドを 1 つの物理エントリーに格納する形式 (Vorbis `DATE` や MP4 `©day` の `year` / `recordingDate`、`trkn` の `trackNumber` / `trackTotal`) では、片側だけを削除しても相方の値は保持されます。

### カバー アートの編集

```ts
import { loadTrack, saveTrack, PictureKind } from "@akabeko/music-metadata-editor";
import { readFile } from "node:fs/promises";

const track = await loadTrack("./song.mp3");
const cover = await readFile("./cover.jpg");
const edited = {
  ...track,
  pictures: [
    { mimeType: "image/jpeg", kind: PictureKind.CoverFront, data: cover },
  ],
};

await saveTrack(edited, { source: "./song.mp3" });
```

### 歌詞の編集

```ts
const edited = {
  ...track,
  lyrics: {
    language: "jpn",
    description: "Lyrics",
    unsynchronized: "1 行目\n2 行目\n",
  },
};

await saveTrack(edited, { source: "./song.mp3" });
```

同期歌詞を扱う場合は `lyrics.synchronized` に `{ timeMs, text }[]` を `timeMs` 昇順で渡してください。

### チャプターの編集

`Track.chapters` は `ChapterInfo[]` です。`normalizeChapters` を使うと、開始時刻だけの入力から書き込める一覧を作れます。`startMs` の昇順に並べ、`endMs` を次のチャプターの開始 (最後は曲の長さ) で補い、`id` がなければ振ります。

```ts
import { loadTrack, normalizeChapters, saveTrack } from "@akabeko/music-metadata-editor";

const track = await loadTrack("./book.m4b");
const chapters = normalizeChapters({
  chapters: [
    { startMs: 0, title: "Intro" },
    { startMs: 15_000, title: "Chapter 1" },
  ],
  durationMs: track.durationMs,
});

await saveTrack({ ...track, chapters }, { source: "./book.m4b" });
```

`saveTrack` は常に `track.chapters` を書きます (`Track` の必須フィールドです)。配列はファイルのチャプターを差し替え、`[]` は削除します。ファイルのチャプターに触れずに保存するには、`writeMetadata` を使い `WriteOptions.chapters` を省略します。

| フォーマット | 保存先 | 書き込みで残るフィールド | 件数の上限 |
| --- | --- | --- | --- |
| MP3 / WAV / AIFF | ID3v2 の `CHAP` / `CTOC` | `endMs`、`title`、`url`、`picture` | 255 |
| MP4 / M4A / M4B | Nero の `chpl` と QuickTime の chapter track (両方を書く) | `endMs`、`title` | なし (Nero 側は 255) |
| FLAC / Ogg Vorbis / Opus | Vorbis Comment の `CHAPTERxxx` | `title`、`url` | 999 |
| WMA / APE | — | — | — |

- `getChapterSupport(format)` は同じ情報 (`supported` / `fields` / `maxCount` / `cappedCopy`) を返すので、書き込みで落ちるフィールドを事前に判定できます。フォーマットが持てないフィールドと上限を超えたチャプターは、エラーなしで落とします。
- `subChapters` の階層はどのフォーマットにも保存されず、葉のチャプターだけを書きます。読み取りの結果は常に平坦な一覧で、入れ子の `CTOC` を持つ ID3v2 でも同じです。
- ファイルから読めるチャプターと同じものは書き直しません。読み込んだ `Track` をほかの編集のあとで保存しても、他のツールが書いた内容 (入れ子の `CTOC`、MP4 のチャプター画像、表記の揺れた Vorbis Comment のエントリー) はそのまま残ります。
- MP4 のチャプター画像は読みません。画像を持つファイルには警告 `MP4_CHAPTER_PICTURES_WARNING_CODE` (`"mp4-chapter-pictures"`) が付きます。チャプターを書き換えると画像が失われるため、`overwriteChapterPictures: true` を渡さない限り `chapter-pictures-present` を投げます。
- `parseChapterTimecode` / `formatChapterTimecode` は、ミリ秒と `HH:MM:SS.mmm` の文字列を相互に変換します。Vorbis Comment と CLI の時刻付きテキストが使う書式です。

フォーマットごとの詳細は [field-mapping.ja.md](https://github.com/akabekobeko/npm-music-metadata-editor/blob/main/docs/field-mapping.ja.md#チャプター) を参照してください。

## 2 層構造の API

| レイヤ | 関数 | 用途 |
| --- | --- | --- |
| 高レベル | `loadTrack`, `saveTrack` | 多くのケースで利用。`additionalFields` / `warnings` の既定値が補われた安定した `Track` Plain Object を返す。 |
| 低レベル | `readMetadata`, `writeMetadata` | 生の `MetadataReadResult` を扱いたい場合や `WriteOptions` を直接指定したい場合に使う。 |

両レイヤで同じ `ReadOptions` (例: MP3 の `tagPriority`) と `format` 強制オプション (拡張子やシグネチャから判定できないファイル向け) を共有します。

```ts
import { readMetadata } from "@akabeko/music-metadata-editor";

const result = await readMetadata("./song.mp3", { tagPriority: ["ape", "id3v2", "id3v1"] });
```

## エラーと警告

スローされる例外はすべて `MmeError` で、所定の `code` を持つタグ付き `Error` です。

```ts
import { loadTrack, isMmeError } from "@akabeko/music-metadata-editor";

try {
  await loadTrack("./mystery.bin");
} catch (error) {
  if (isMmeError(error) && error.code === "unsupported-format") {
    // ...
  }
}
```

| Code | 意味 |
| --- | --- |
| `unsupported-format` | フォーマットを検出できなかった、または該当する reader/writer が登録されていない。 |
| `invalid-tag` | タグ ブロックは見つかったが、バイト列が構造的に不正。 |
| `truncated-input` | 必要な構造を読み終える前に入力が終端した。 |
| `unsupported-feature` | 入力が未対応の機能 (例: 圧縮 / 暗号化) を使っている。 |
| `chapter-pictures-present` | チャプター画像を持つ MP4 ファイルのチャプターを書き換えようとした。`overwriteChapterPictures: true` を渡すと、画像を削除して書き込む。 |

回復可能な問題は例外をスローせず、`Track.warnings: readonly Warning[]` に non-fatal な diagnostic として収集されます。例えば有効なタグの中で 1 つだけ壊れた frame があるケースなどが該当します。

## フィールド対応表

各タグ形式と共通 `TagData` の対応関係は [field-mapping.ja.md](https://github.com/akabekobeko/npm-music-metadata-editor/blob/main/docs/field-mapping.ja.md) を参照してください。

## ドキュメント

- [docs/](https://github.com/akabekobeko/npm-music-metadata-editor/tree/main/docs) — ドキュメント目次
- [docs/rules/](https://github.com/akabekobeko/npm-music-metadata-editor/tree/main/docs/rules) — コーディング / テスト / Git のルール
- [docs/plan.md](https://github.com/akabekobeko/npm-music-metadata-editor/blob/main/docs/plan.md) — パッケージ別実装計画の索引

## 参考資料

参考実装:

- [Zeugma440/atldotnet](https://github.com/Zeugma440/atldotnet)
  - 本プロジェクトが機能面の参考実装として参照している C# 製音声メタデータ ライブラリ
  - 各フォーマット対応状況の互換性表: [Google Sheets](https://docs.google.com/spreadsheets/d/1Wo9ifsKbBloofdWCsoXziAtaS-QVjqci5aavAV8dt2U/)

仕様 / リファレンス資料:

- [ID3v2.3](https://id3.org/id3v2.3.0) / [ID3v2.4 構造](https://id3.org/id3v2.4.0-structure) / [ID3v2.4 フレーム](https://id3.org/id3v2.4.0-frames)
- [APE Tag (HydrogenAudio wiki)](https://wiki.hydrogenaud.io/index.php?title=APE_key) と [Monkey's Audio](https://www.monkeysaudio.com/)
- [FLAC フォーマット](https://xiph.org/flac/format.html) と [Vorbis Comment](https://xiph.org/vorbis/doc/v-comment.html)
- [RFC 3533 — Ogg Encapsulation](https://datatracker.ietf.org/doc/html/rfc3533) と [RFC 7845 — Ogg Encapsulation for Opus](https://datatracker.ietf.org/doc/html/rfc7845)
- [ISO/IEC 14496-12 — ISO Base Media File Format (MP4)](https://en.wikipedia.org/wiki/ISO/IEC_base_media_file_format) と [iTunes Metadata atoms (AtomicParsley)](https://atomicparsley.sourceforge.net/mpeg-4files.html)
- [RIFF (Wikipedia)](https://en.wikipedia.org/wiki/Resource_Interchange_File_Format) / [WAV `LIST/INFO`](https://www.recordingblogs.com/wiki/list-chunk-of-a-wave-file) / [AIFF (Wikipedia)](https://en.wikipedia.org/wiki/Audio_Interchange_File_Format)
- [Advanced Systems Format (ASF / WMA)](https://en.wikipedia.org/wiki/Advanced_Systems_Format)
