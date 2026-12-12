# 現状

v1.2.0 時点での chapter 対応の調査結果です。対象は `packages/core` / `packages/cli` / `packages/gui` のソースです。

## core

### 型

`ChapterInfo` (`src/types.ts`) は次のフィールドを持ちます。

| フィールド | 型 | 内容 |
| --- | --- | --- |
| `id` | `string` | ファイル内で一意の識別子 (ID3v2 の Element ID) |
| `startMs` / `endMs` | `number` | 開始と終了 (ミリ秒、終了は排他的) |
| `title` | `string?` | 表示名 |
| `url` | `string?` | 関連 URL |
| `picture` | `PictureInfo?` | chapter の画像 |
| `subChapters` | `ChapterInfo[]?` | ID3v2 の `CTOC` から得た階層 |

`Track.chapters` と `MetadataReadResult.chapters` は常に配列です。`WriteOptions.chapters` は省略すると既存を保持し、配列を渡すと丸ごと差し替えます。

### フォーマット別の対応

| フォーマット | 読み取り | 書き込み | 実装 |
| --- | --- | --- | --- |
| MP3 | 可 | 可 | ID3v2 の `CHAP` / `CTOC` |
| WAV / AIFF | 可 | 可 | 埋め込みの ID3v2 chunk |
| MP4 / M4A | 不可 (常に `[]`) | 不可 (`chapters` を参照しない) | なし |
| FLAC / Ogg / Opus | 不可 (常に `[]`) | 不可 (`chapters` を参照しない) | なし |
| WMA / APE | 不可 (常に `[]`) | 不可 | なし |

ID3v2 の変換は `src/extras/chapter/converters/` にあります。

- `chapToChapter` / `chapterToChap`: `CHAP` frame と `ChapterInfo` の相互変換。sub-frame の `TIT2` を `title`、`WXXX` を `url`、`APIC` を `picture` に対応させる
- `ctocToHierarchy` / `buildCtoc`: `CTOC` frame と階層の相互変換

### chapter を持てないフォーマットへ書いたとき

`writeMp4` / `writeFlac` などは `options.chapters` を読まないため、渡しても何も起きません。エラーも `Warning` も出ません。

既存の chapter は次の理由で残ります。

- MP4: `moov` の子は `udta.meta` 以外をそのまま複写し、`stco` / `co64` はすべての track について補正する。`chpl` も chapter track も変更されない
- FLAC / Ogg: 解釈しない Vorbis Comment のエントリーは `preserveEntries` として書き戻す。`CHAPTERxxx` も残る

## CLI

`mme chapter` に 3 つのサブコマンドがあります (`src/commands/chapter/`)。

| コマンド | 動作 |
| --- | --- |
| `list <file> [--pretty]` | `track.chapters` を JSON (既定) か表で出力 |
| `set <file> --json <path>` | JSON (`ChapterInfo[]`) で丸ごと差し替え。`-` で標準入力 |
| `clear <file>` | `chapters: []` で保存 |

`validateChapters` は次を検証します。

- `id` が空でない文字列で、全体で一意
- `startMs` / `endMs` が有限の数値で、`endMs > startMs`
- `startMs` が厳密に単調増加

core に委ねているため、MP4 や FLAC に `set` しても成功の表示 (`[mme] wrote: <file>`) だけが出て、chapter は書かれません。

## GUI

- スプレッドシートに `chapters` 列があり、件数を表示する。列は常に編集不可 (`NEVER_EDITABLE_COLUMNS`)
- 編集ダイアログは Pictures と Lyrics のみ。chapter 用はない
- `isTrackDirty` は chapter を比較しない
- `saveDirtyRows` は、変更の有無に関わらず `row.track.chapters` を保存要求に含める

## 見つかった不整合

| 箇所 | 内容 | v1.3 での対応 |
| --- | --- | --- |
| GUI の対応マトリックス (`buildFormatSupportMatrix`) | `mp4` / `m4a` の `chapters` が `true`。core は MP4 の chapter を書けない | core の `getChapterSupport` から組み立てるようにした (Phase 6) |
| GUI の `supportsChapters` | Renderer で参照されていない。Pictures / Lyrics と違い、開く操作そのものがない | `chapters` セルの有効・無効と Chapters ダイアログを開く判定に使う (Phase 6) |
| CLI の `architecture.md` | `mme chapter` の説明が「ID3 CHAP / MP4 chap」。MP4 は未対応 | 対象の形式と入出力を現状に合わせた (Phase 7) |
| core の `phase-09-extras.md` | 「MP4 の chapter atom は読み込みのみ」と計画していたが、読み取りも実装されていない | 当時の計画として残し、v1.3 で実装した旨を注記した (Phase 7) |
| CLI の `set` | 未対応フォーマットでも成功と表示する | 終了コード `3` のエラーにした (Phase 5) |

## v1.3 への影響

GUI が常に `chapters` を送る挙動は、現在は ID3v2 でしか意味を持たず、読んだ値をそのまま書き戻すだけなので害がありません。MP4 の書き込みを実装すると、tag だけを編集した保存でも chapter が書き直されます。本ライブラリーが保持しない情報が失われ、chapter 画像を持つファイルでは保存そのものが拒否されるため、GUI は chapter を変更した行だけ `chapters` を送るよう改めます ([GUI の Chapters ダイアログ](../features/gui-chapters-dialog.md))。
