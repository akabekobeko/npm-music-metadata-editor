# v1.3 スコープ

v1.3 でやること・やらないことを定義します。

## 方針

公開型 `ChapterInfo` は変えず、対応フォーマットを増やします。フォーマットごとに持てる情報が違うため、持てないフィールドは書き込み時に落とし、その対応を core が公開します ([chapter モデル](architecture/chapter-model.md))。

`WriteOptions.chapters` の「省略時は既存を保持、配列を渡すと丸ごと差し替え」という規則は維持します。chapter を編集していない保存では、他のツールが書いた chapter を 1 バイトも変えません。

MP4 は Nero と QuickTime の両方を書きます。QuickTime 形式の書き方は ATL.NET を踏襲します。既存の chapter 画像を失う上書きは、API のオプションで明示されたときだけ行います。

## v1.3 でやること

### core

- MP4 / M4A / M4B の chapter の読み取り。Nero 形式 (`chpl`) と QuickTime 形式 (chapter 用 text track) の両方 ([MP4 chapter の読み取り](architecture/mp4-read.md))
- MP4 / M4A / M4B の chapter の書き込み。常に両形式を書く ([MP4 chapter の書き込み](architecture/mp4-write.md))
- 既存の chapter 画像の保護。`WriteOptions.overwriteChapterPictures` を指定しない限り、画像を失う書き込みを拒否する
- FLAC / Ogg Vorbis / Opus の chapter の読み書き ([Vorbis Comment chapter](architecture/vorbis-comment.md))
- chapter の正規化 (`endMs` と `id` の補完) と、フォーマット別の対応状況の公開 ([chapter モデル](architecture/chapter-model.md))

### CLI

- `mme chapter list / set / clear` の対応フォーマット拡大
- `set --json` で `id` と `endMs` を省略可能にする
- 時刻付きテキストでの入出力 (`list --text` / `set --text`)
- chapter を持てないフォーマットへの `set` をエラーにする ([CLI の chapter コマンド](features/cli-chapter.md))
- `--overwrite-pictures` を指定しない限り、既存の chapter 画像を失う `set` / `clear` を行わない

### GUI

- Chapters ダイアログ (一覧、追加、編集、削除、テキストの取り込みと書き出し)
- `chapters` 列のセルからダイアログを開く。未対応フォーマットは Toast で案内する
- chapter を変更した行だけ `chapters` を保存に含める ([GUI の Chapters ダイアログ](features/gui-chapters-dialog.md))
- 既存の chapter 画像がある track では、上書きするかをダイアログのチェックボックスで選ぶ

## v1.3 でやらないこと

| 機能 | 備考 |
| --- | --- |
| MP4 の chapter 画像の読み書き | QuickTime 形式は chapter ごとの画像を別の video track で持つ。画像そのものは読まず、書かない。存在の検出と、上書きの保護だけを行う |
| MP4 の chapter URL | QuickTime 形式の `href` などは扱わない。`url` は ID3v2 と Vorbis Comment のみ |
| WMA / APE の chapter | ATL.NET にも実装がなく、広く使われる格納方法が見当たらない。対応状況は「不可」のまま |
| FLAC の `CUESHEET` block | CD の index 用で title を持てない。Vorbis Comment の `CHAPTERxxx` のみ扱う |
| Matroska (MKA) | コンテナー自体が未対応 |
| chapter の階層編集 | ID3v2 の入れ子の `CTOC` は平坦な一覧として読む。chapter を変えない保存ではそのまま保持し、chapter を書き換えると平坦な `CTOC` になる。GUI は平坦な一覧として扱う |
| 再生しながらの時刻合わせ | GUI は再生機能を持たない。時刻は手入力かテキストの取り込みで与える |
| 外部 chapter 形式の変換 | ffmetadata、cue sheet、Podlove Simple Chapters などは扱わない。時刻付きテキストと JSON のみ |

## 非機能要件

- chapter を指定しない保存で、既存の chapter (他ツールが書いた `chpl`、chapter track、`CHAPTERxxx`) をそのまま残すこと
- 壊れた入力で例外を投げず、読める範囲を返して `Warning` を付けること。件数と長さには上限を設ける ([MP4 chapter の読み取り](architecture/mp4-read.md))
- ランタイム依存を増やさないこと (core は依存なし、CLI は `commander` のみのまま)
- 書き込んだファイルを ffprobe と、手元で確認できる再生アプリで読めること。ffprobe での確認は CI で行う ([MP4 chapter の書き込み](architecture/mp4-write.md) の「外部の reader での確認」)

## 決定事項

調査結果をもとに決めた事項です。実装フェーズで決めた細部 (`Warning` と `MmeError` の `code`、CLI の終了コード、確認対象の再生アプリなど) は、各ページに決定として反映済みです。

| 事項 | 決定 | 参照 |
| --- | --- | --- |
| MP4 で書く形式 | Nero と QuickTime の両方を常に書く。選択のオプションは設けない | [書き込み](architecture/mp4-write.md) |
| 既存の chapter 画像 | MP4 に chapter 画像があるファイルに限り、上書きするかを選べるようにする。API は `overwriteChapterPictures` (既定は上書きしない)、CLI は `--overwrite-pictures` を指定したときだけ上書き、GUI はチェックボックス | [書き込み](architecture/mp4-write.md) |
| QuickTime 形式の書き方 | ATL.NET を踏襲する。sample は最初の `mdat` の先頭に挿入し、先頭 chapter が 0 秒以外でもそのまま書く | [書き込み](architecture/mp4-write.md) |
| MP4 で読む形式の優先順位 | QuickTime を優先し、Nero のほうが件数が多いときだけ Nero | [読み取り](architecture/mp4-read.md) |
| Vorbis Comment の番号 | 書き込みは `001` 始まりで振り直す。読み取りは 000 始まりも受け付ける | [Vorbis Comment chapter](architecture/vorbis-comment.md) |
| 階層つき chapter | 平坦化して扱う。どのフォーマットへも葉の chapter だけを書き、GUI は平坦な一覧で表示して、適用すると階層が失われる旨を示す | [chapter モデル](architecture/chapter-model.md)、[Chapters ダイアログ](features/gui-chapters-dialog.md) |
