# CLI の chapter コマンド

`mme chapter` の v1.3 での変更です。サブコマンドの構成 (`list` / `set` / `clear`) は v1.2 のままです。現状は [現状](../research/current-state.md) を参照してください。

## 対応フォーマット

core の対応にあわせて、MP4 / M4A / M4B と FLAC / Ogg Vorbis / Opus でも動くようになります。CLI 側にフォーマットごとの分岐は持たず、core の `getChapterSupport` で判定します ([chapter モデル](../architecture/chapter-model.md))。

## 変更の一覧

| コマンド | v1.2 | v1.3 |
| --- | --- | --- |
| `list <file>` | JSON | 変更なし |
| `list <file> --pretty` | 表 | 変更なし |
| `list <file> --text` | — | 時刻付きテキストを出力 |
| `set <file> --json <path>` | `id` / `endMs` が必須 | `id` / `endMs` を省略可能 |
| `set <file> --text <path>` | — | 時刻付きテキストから設定 |
| `clear <file>` | 全削除 | 変更なし |
| `set` / `clear` の `--overwrite-pictures` | — | 既存の chapter 画像を失う書き込みを許可 |

`--json` と `--text` は同時に指定できません。`set` はどちらか一方が必須です。`--pretty` と `--text` も同時に指定できません。

## JSON の省略可能フィールド

Nero と Vorbis Comment は `id` も終了時刻も持ちません。これらのフォーマットで `id` と `endMs` を書かせるのは無意味なので、省略を認めます。

```json
[
  { "startMs": 0, "title": "Intro" },
  { "startMs": 15000, "title": "Creating a new production", "url": "https://example.com/" }
]
```

- 省略した値は core の `normalizeChapters` が補う。`endMs` は次の chapter の開始、最後は曲の長さ。`id` は `chp<n>`
- 並び順は問わない。`startMs` で並べ替える
- v1.2 の JSON (`id` / `endMs` あり) はそのまま通る。`list` の出力を `set` に渡せる

### 検証

`validateChapters` の規則を次のとおり改めます。違反は従来どおり usage error (終了コード 2) です。

| 規則 | v1.2 | v1.3 |
| --- | --- | --- |
| `startMs` が有限の数値 | 必須 | 必須。0 以上も検査する |
| `id` が空でない文字列 | 必須 | 指定した場合のみ検査 |
| `endMs` が有限で `startMs` より大きい | 必須 | 指定した場合のみ検査 |
| `id` が一意 | 必須 | 指定したものの間で検査 |
| `startMs` が厳密に単調増加 | 必須 | 並び順は不問。**同じ `startMs` の重複だけ** を拒否する |

`subChapters` を含む JSON は ID3v2 では従来どおり書けます。それ以外のフォーマットでは平坦化されます。

## 時刻付きテキスト

1 行に 1 chapter の形式です。動画サイトの概要欄などで広く使われる書き方にあわせます。

```
00:00:00.000 Intro
00:00:15.000 Creating a new production
00:01:51.500 Get a free account!
```

### 読み取り (`set --text`)

- 行の先頭が時刻、空白をはさんで残りが title。title のない行も有効
- 時刻は `H:MM:SS`、`MM:SS`、小数部つき (`.mmm`) を受け付ける。解釈は core の `parseChapterTimecode` と同じ ([Vorbis Comment chapter](../architecture/vorbis-comment.md))
- 空行と、`#` で始まる行は無視する
- 時刻として解釈できない行があれば、行番号を示して usage error にする
- `-` で標準入力から読む (`--json` と同じ)
- 文字コードは UTF-8。先頭の BOM は取り除く

### 書き出し (`list --text`)

- `HH:MM:SS.mmm` と title を空白 1 つで区切る
- `url` / `picture` / 終了時刻 / 階層は出力しない。必要なら JSON を使う
- 階層つきの chapter は平坦化して出力する

テキストは `url` などを持てないため、`list --text` の出力を `set --text` に渡すとそれらは失われます。ヘルプに明記します。

## 未対応フォーマット

`getChapterSupport(format).supported` が `false` のフォーマット (WMA / APE) の扱いです。

| コマンド | 動作 |
| --- | --- |
| `list` | 空の一覧を出力 (v1.2 と同じ) |
| `set` | エラー。`[mme] error: <FORMAT> does not support chapters` を出し、ファイルは変更しない |
| `clear` | 何もせず成功。削除するものがないため |

終了コードは既存の体系 (`docs/pkg/cli/` の設計) にあわせて実装時に決めます。v1.2 は成功と表示して何も書かないため、挙動の変更になります。

## 既存の chapter 画像の上書き

MP4 のファイルが chapter 画像の track を持つ場合、chapter を書き換えると画像が失われます ([MP4 chapter の書き込み](../architecture/mp4-write.md))。`set` と `clear` は、**オプションを指定しない限り上書きしません**。

| 指定 | 動作 |
| --- | --- |
| なし | エラー。ファイルは変更しない |
| `--overwrite-pictures` | 画像の track を取り除いて書き込む |

```
$ mme chapter set book.m4b --json chapters.json
[mme] error: book.m4b has chapter pictures that would be removed; pass --overwrite-pictures to replace the chapters

$ mme chapter set book.m4b --json chapters.json --overwrite-pictures
[mme] note: chapter pictures removed
[mme] wrote: book.m4b
```

- 判定は core に任せる。`saveTrack` に `overwriteChapterPictures` を渡し、拒否の `MmeError` を受けたら上の文言に変換する
- chapter 画像のないファイルと、MP4 以外のフォーマットでは、オプションの有無で動作は変わらない
- `list` は画像の track があることを stderr に 1 行で知らせる (読み取りの `Warning` を既存の仕組みで表示する)
- `mme write` など chapter を変更しないコマンドは画像に触れない。オプションも持たない。これらのコマンドは読み込んだ chapter をそのまま core へ渡すが、core はファイルと同じ chapter を書き直さない ([MP4 chapter の書き込み](../architecture/mp4-write.md) の「変更のない chapter」)

## 落ちるフィールドの案内

書き込み先が持てないフィールドを入力が含むとき、stderr に 1 行で知らせます。書き込みは続行します。

```
[mme] note: FLAC cannot store chapter pictures; 3 dropped
[mme] note: M4A stores at most 255 chapters in the Nero list; 5 not written there
```

- 対象は `url` / `picture` / `subChapters` と件数の超過
- `endMs` が落ちること (Nero / Vorbis Comment) は、形式の性質なので案内しない
- 判定は `getChapterSupport` の `fields` と `maxCount` で行う

## ファイル配置

```
packages/cli/src/commands/chapter/
  chapter.ts                  --text の追加、排他の検査
  listChapter.ts              --text の分岐
  setChapter.ts               --text の分岐、未対応フォーマットのエラー、案内、--overwrite-pictures
  clearChapter.ts             --overwrite-pictures
  parseChaptersJson.ts        ChapterDraft[] を返すよう変更
  parseChaptersText.ts        新規
  formatChaptersText.ts       新規
  validateChapters.ts         規則の変更
  describeDroppedFields.ts    新規
```

## テスト

- `validateChapters`: 省略の組み合わせ、同じ `startMs` の重複、負の値
- `parseChaptersText`: 時刻の表記の幅、title なし、空行とコメント、不正な行の行番号、BOM
- `formatChaptersText` と `parseChaptersText` の round-trip
- `set`: 未対応フォーマットでファイルが変更されないこと、案内の文言
- `set` / `clear`: chapter 画像を持つファイルで、オプションなしは拒否されファイルが変わらないこと、`--overwrite-pictures` で書けること
- 各フォーマットでの `set` → `list` の一致
