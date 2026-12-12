# @akabeko/music-metadata-editor-cli

[![npm](https://img.shields.io/npm/v/@akabeko/music-metadata-editor-cli.svg)](https://www.npmjs.com/package/@akabeko/music-metadata-editor-cli)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

日本語 / [English](README.md)

`mme` は [@akabeko/music-metadata-editor](../core) のコマンドライン版です。Node.js 用の API と同じコア ライブラリを共有し、音楽ファイルのメタデータ (タグ、埋め込み画像、チャプター マーク、歌詞) を読み書きできます。

## 動作環境

- Node.js 24 以降 (`@akabeko/music-metadata-editor` と同じ)

## インストール

```sh
# グローバル インストール
npm install -g @akabeko/music-metadata-editor-cli

# またはインストールせずに実行
pnpm dlx @akabeko/music-metadata-editor-cli --help
npx @akabeko/music-metadata-editor-cli --help
```

bin 名は `mme` です。

## クイック スタート

```sh
# JSON でメタデータを読む
mme read song.mp3

# 特定フィールドだけ取り出す
mme read song.mp3 --field tag.title

# タグを書き込む (既定は atomic)
mme write song.mp3 --title 'Hello' --artist 'World'

# 埋め込みカバー アートをファイルに取り出す
mme picture extract song.mp3 --output cover.jpg

# 歌詞を LRC 形式で表示する
mme lyrics get song.mp3 --format lrc
```

各サブコマンドの全フラグは `mme help <subcommand>` または `mme <subcommand> --help` で参照できます。

## サブコマンド

| コマンド | 用途 |
| --- | --- |
| `mme read [file]` | メタデータの読み込み (既定 JSON、`--pretty` で人間可読、`--field` で単一値)。stdin からのストリーム読み込みにも対応 |
| `mme write [file]` | タグ フィールドの設定 / クリア。ファイル モードは atomic 書き込み既定。`--dry-run` で書き込みなしの確認 |
| `mme picture extract <file>` | 埋め込み画像をファイル / stdout に取り出す |
| `mme picture set <file>` | 埋め込み画像を追加。`--replace` で既存画像を置換 |
| `mme picture clear <file>` | 埋め込み画像を削除 (`--kind` でスコープ指定可) |
| `mme chapter list <file>` | チャプター マークの一覧 (JSON、`--pretty` 表、`--text` 時刻付きテキスト) |
| `mme chapter set <file>` | `--json` または `--text` (時刻付きテキスト) からチャプター列を入れ替え |
| `mme chapter clear <file>` | 全てのチャプター マークを削除 |
| `mme lyrics get <file>` | 歌詞を `text` (既定) / `lrc` / `json` で表示 |
| `mme lyrics set <file>` | `--text` / `--lrc` / `--json` から歌詞を埋め込む |
| `mme lyrics clear <file>` | 埋め込み歌詞を削除 |

### グローバル フラグ

| フラグ | 動作 |
| --- | --- |
| `-V, --version` | CLI のバージョンを表示 |
| `-h, --help` | ヘルプを表示 |
| `--no-color` | stderr の ANSI 色出力を無効化 |
| `--quiet` | info / warning ラインを抑止 (error は残す) |
| `--verbose` | debug トレースを出力。`--quiet` と同時指定すると exit code `2` |

[NO_COLOR](https://no-color.org/) と [FORCE_COLOR](https://force-color.org/) 環境変数も尊重します。

## チャプター

`mme chapter` は MP3 / WAV / AIFF (ID3v2)、MP4 / M4A / M4B (Nero と QuickTime のチャプター)、FLAC / Ogg Vorbis / Opus (Vorbis Comment) で使えます。

```sh
# JSON (既定)、表、時刻付きテキスト
mme chapter list song.m4a
mme chapter list song.m4a --pretty
mme chapter list song.m4a --text

# JSON または時刻付きテキストからチャプターを入れ替え (`-` は stdin)
mme chapter set song.flac --json chapters.json
mme chapter set song.flac --text chapters.txt
mme chapter list song.m4a --text | mme chapter set song.opus --text -

# 全てのチャプターを削除
mme chapter clear song.mp3
```

### JSON

`set --json` はチャプターの配列を受け取ります。必須なのは `startMs` だけで、`id` と `endMs` は省略でき、並び順も問いません。

```json
[
  { "startMs": 0, "title": "Intro" },
  { "startMs": 15000, "title": "Creating a new production", "url": "https://example.com/" }
]
```

- チャプターは `startMs` の順に並べ替えます。省略した `endMs` は次のチャプターの開始 (最後は曲の長さ)、省略した `id` は `chp<n>` になります。
- `mme chapter list` の出力は、そのまま `set --json` に渡せます。
- 不正な入力は引数不正 (exit code `2`) です: 負または数値でない `startMs`、同じ `startMs` の重複、`startMs` より後でない `endMs`、空または重複した `id`。
- `subChapters` に入れ子にしたチャプターは指定どおりに書くため、それぞれ `id` と `endMs` が必要です。ID3v2 以外のフォーマットには、最も内側のチャプターだけが残ります。

### 時刻付きテキスト

`list --text` と `set --text` は 1 行に 1 チャプターの形式です。開始時刻、空白、タイトルの順に書きます。

```
00:00:00.000 Intro
00:00:15.000 Creating a new production
00:01:51.500 Get a free account!
```

- `set --text` は `H:MM:SS` と `MM:SS` を、小数部 (`.mmm`) の有無にかかわらず受け付けます。タイトルは省略できます。空行と `#` で始まる行は無視します。文字コードは UTF-8 で、先頭の BOM は無視します。
- 時刻で始まらない行は引数不正 (exit code `2`) で、行番号を示します。
- 時刻付きテキストが持てるのは開始時刻とタイトルだけです。`list --text` の出力を `set --text` に渡すと、`url`、`picture`、終了時刻、階層は失われます。残したい場合は JSON を使ってください。
- `--json` と `--text` は同時に指定できず、`set` にはどちらか一方が必要です。`--pretty` と `--text` も同時に指定できません。

### フォーマットが持てない値

書き込み先のフォーマットが持てない値を入力が含むとき、`set` は stderr で知らせたうえで残りを書き込みます。

```
[mme] note: FLAC cannot store chapter pictures; 3 dropped
[mme] note: M4A stores at most 255 chapters in the Nero list; 5 not written there
```

WMA と APE はチャプターを持てません。`list` は空の一覧を出力し、`clear` は何もせず成功し、`set` はファイルを変更せずに exit code `3` で失敗します。

```
[mme] error: WMA does not support chapters
```

> v1.3 での変更: WMA / APE への `set` は、これまで何も書かずに成功と表示していました。

### MP4 のチャプター画像

MP4 / M4B には、チャプターごとの画像を持つファイルがあります。`mme` はこの画像を読み書きせず、チャプターを書き換えると画像が失われるため、`set` と `clear` は `--overwrite-pictures` を指定しない限り書き込みを拒否します。`list` は画像があることを stderr の warning で知らせます。

```
$ mme chapter set book.m4b --json chapters.json
[mme] error: book.m4b has chapter pictures that would be removed; pass --overwrite-pictures to replace the chapters

$ mme chapter set book.m4b --json chapters.json --overwrite-pictures
[mme] note: chapter pictures removed
[mme] wrote: book.m4b
```

チャプター画像のないファイルと MP4 以外のフォーマットでは、このオプションの有無で動作は変わりません。チャプターを編集しないコマンド (`mme write`、`mme picture`、`mme lyrics`) は画像に触れません。

## 終了コード

リポジトリ全体と同じ終了コード表を採用します。**マスターは [`docs/pkg/cli/plan/phase-01-foundation.md`](../../docs/pkg/cli/plan/phase-01-foundation.md)**、本表はクイック リファレンスです。

| コード | 意味 |
| --- | --- |
| `0` | 成功 |
| `1` | 未分類のエラー (未マッピングの `MmeError.code` のフォールバックも兼ねる) |
| `2` | 引数不正 (commander の使い方ミス。`--quiet` + `--verbose` も含む) |
| `3` | フォーマット未対応 (`MmeError.code === "unsupported-format"`)。フォーマットがコマンドの書き込む内容を持てない場合 (WMA / APE への `mme chapter set`) も含む |
| `4` | ファイル / ストリーム I/O 失敗 (`ENOENT`、`EACCES` など) |
| `5` | タグの構造異常 (`MmeError.code === "invalid-tag"`) |

CI / シェル運用は `if [ $? -eq 0 ]; then ...; fi` を前提にできます。判明している失敗は表に従い、未分類のものは無関係なコードを使い回さず `1` に集約します。

## 既知の制限

- JSON 出力に `pictures[].data` は **含まれません** (バイナリは JSON 上で読めないため)。`byteLength` のみを残し、本体は `mme picture extract` で取得してください。
- `mme write --clear all` は使えますが、ストリーム モード (`mme write --stdin`) では `--clear` を使えません (現在のトラックを差し引く必要があるため)。クリア操作はファイル モードで行ってください。
- `mme lyrics get --format text` は LRC の同期タイミングを落とします。タイムスタンプを残したい場合は `--format lrc` または `--format json` を指定してください。
- シェル補完スクリプトは未提供です。`commander` 系の補完ツール (`@commander-js/extra-typings`、`bash-complete-commander` など) を将来的に同梱する余地を残しています。

## 既存ツールとの対応表

他の代表的なタグ ツールと `mme` の対応 (簡易表)。1:1 にならないフラグもあるので、最終的な仕様は `mme <subcommand> --help` を参照してください。

### eyeD3 (ID3 / MP3)

| eyeD3 | mme |
| --- | --- |
| `eyeD3 song.mp3` | `mme read song.mp3 --pretty` |
| `eyeD3 --title 'X' song.mp3` | `mme write song.mp3 --title 'X'` |
| `eyeD3 --artist 'A' --album 'B' song.mp3` | `mme write song.mp3 --artist 'A' --album 'B'` |
| `eyeD3 --add-image cover.jpg:FRONT_COVER song.mp3` | `mme picture set song.mp3 --input cover.jpg --kind cover-front` |
| `eyeD3 --remove-all-images song.mp3` | `mme picture clear song.mp3` |
| `eyeD3 --remove-all song.mp3` | `mme write song.mp3 --clear all` |

### mid3v2 (mutagen / ID3v2)

| mid3v2 | mme |
| --- | --- |
| `mid3v2 song.mp3` | `mme read song.mp3 --pretty` |
| `mid3v2 -t 'X' song.mp3` | `mme write song.mp3 --title 'X'` |
| `mid3v2 -a 'A' -A 'B' song.mp3` | `mme write song.mp3 --artist 'A' --album 'B'` |
| `mid3v2 --picture cover.jpg song.mp3` | `mme picture set song.mp3 --input cover.jpg` |
| `mid3v2 --delete-all song.mp3` | `mme write song.mp3 --clear all` |

### metaflac (FLAC)

| metaflac | mme |
| --- | --- |
| `metaflac --show-tag=TITLE song.flac` | `mme read song.flac --field tag.title` |
| `metaflac --set-tag=TITLE='X' song.flac` | `mme write song.flac --title 'X'` |
| `metaflac --import-picture-from=cover.jpg song.flac` | `mme picture set song.flac --input cover.jpg` |
| `metaflac --remove-all-tags song.flac` | `mme write song.flac --clear all` |

### AtomicParsley (MP4 / M4A / M4B)

| AtomicParsley | mme |
| --- | --- |
| `AtomicParsley song.m4a` | `mme read song.m4a --pretty` |
| `AtomicParsley song.m4a --title 'X'` | `mme write song.m4a --title 'X'` |
| `AtomicParsley song.m4a --artwork cover.jpg` | `mme picture set song.m4a --input cover.jpg` |
| `AtomicParsley song.m4a --remove artwork` | `mme picture clear song.m4a` |
| `AtomicParsley song.m4a --DeepScan ...` | `mme write song.m4a ...` (`--overWrite` 不要 — 既定で atomic) |

## 開発

`packages/cli` 内:

```sh
pnpm typecheck
pnpm test
pnpm build
```

ワークスペース全体:

```sh
pnpm -r typecheck
pnpm -r test
pnpm -r build
pnpm check
```

publish の dry-run は次のコマンドで確認できます (実 publish は別途):

```sh
pnpm --filter @akabeko/music-metadata-editor-cli publish --dry-run --access public
```

## License

[MIT](LICENSE).
