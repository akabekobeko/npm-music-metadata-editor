# Vorbis Comment chapter

FLAC / Ogg Vorbis / Opus の chapter を読み書きする仕様です。フィールドの仕様と実ファイルでの揺れは [Vorbis Comment の chapter](../research/vorbis-comment.md) を参照してください。

3 つのフォーマットは同じ Vorbis Comment を使うため、変換は 1 か所に置き、`readFlac` / `readOgg` / `writeFlac` / `writeOgg` から呼びます。

## 読み取り

### キーの解釈

Vorbis Comment のエントリーのうち、キーが次の正規表現 (大文字と小文字を区別しない) に合うものを chapter のフィールドとします。

```
^CHAPTER(\d{1,3})(NAME|URL)?$
```

| キー | 対応先 |
| --- | --- |
| `CHAPTER<n>` | `startMs` |
| `CHAPTER<n>NAME` | `title` |
| `CHAPTER<n>URL` | `url` |

- 番号は 1 から 3 桁を受け付ける。`CHAPTER1` と `CHAPTER001` は同じ番号として扱う
- 合わないキー (`CHAPTERS`、`CHAPTER001FOO`、4 桁以上の番号) は chapter として扱わず、通常のエントリーのまま残す
- 開始時刻のない番号 (`NAME` だけがある) は捨てる
- 同じキーが複数あるときは最初の値を使う

### 時刻の解釈

書式は `HH:MM:SS.mmm` です。読み取りでは次の幅を受け付けます。

- 時は 1 桁以上、分と秒は 1 から 2 桁
- 小数部はなくてもよい。あれば 1 桁以上で、**小数として** 解釈する (`.5` は 500 ms、`.50` も 500 ms、`.5004` は 500 ms)
- 小数点は `.` と `,` の両方
- 時を省いた `MM:SS.mmm` も受け付ける (ATL.NET が 1 時間未満でこの形を書くため)

解釈できない値を持つ番号は捨て、`Warning` を付けます。

ATL.NET は 3 桁以外の小数部を「そのままのミリ秒」として読みますが、時刻の表記としては小数が自然なため採りません。ATL.NET が書いたゼロ埋めなしの値 (1050 ms を `.50` と書く) は元の値に戻せませんが、ATL.NET 自身も戻せない値です。

### 組み立て

- `startMs` の昇順に並べる。同じ時刻は番号の昇順
- `endMs` は [chapter モデル](chapter-model.md) の補完に従う
- `id` はキーに書かれていた番号の文字列 (`CHAPTER001` なら `"001"`、`CHAPTER1` なら `"1"`)

## 書き込み

`options.chapters` が渡されたときだけ動きます。ただし、渡された chapter が **ファイルから読める chapter と同じ** なら chapter のエントリーに触れません。

### 変更のない chapter

`loadTrack` が返す `Track` は常に `chapters` を持つため、tag だけを変えて `saveTrack` へ渡すと chapter も渡されます (CLI の `mme write` など)。書き直すと番号と時刻の表記が正規化され、読み取りが捨てるエントリー (開始時刻のない番号、時刻を解釈できない番号) が消えます。

そこで `writeFlac` / `writeOgg` は、渡された chapter を読み取りの結果と比べ、同じなら `chapters` が `undefined` のときと同じ経路を通ります。[MP4](mp4-write.md) の「変更のない chapter」と同じ考え方です。

- 比べるのは末端の chapter を `startMs` 順に並べたものの、開始時刻 (ms 未満は切り捨て)、title、URL。ないものと空文字は同じとみなす
- `id`、`endMs`、`picture`、階層は Vorbis Comment に書かれないので比べない
- chapter として読めるエントリーが 1 つもないファイルに空配列を渡した場合も同じ扱いになり、読み取りが捨てるエントリーは残る
- 判定は `extras/vorbisCommentExtras/matchesVorbisCommentChapters.ts` に置く

### 既存エントリーの置き換え

`writeFlac` / `writeOgg` は、解釈しないエントリーを `preserveEntries` として書き戻します。chapter が渡されたときは、読み取りと同じ正規表現に合うキーを `preserveEntries` から取り除きます。歌詞で `MANAGED_LYRICS_KEYS` を落としているのと同じ仕組みです。

- `options.chapters` が `undefined`: 既存の chapter のエントリーをそのまま残す
- ファイルから読める chapter と同じ: 既存の chapter のエントリーをそのまま残す (上の「変更のない chapter」)
- 空配列: chapter のエントリーを取り除き、何も足さない
- 正規表現に合わないキー (`CHAPTERS` など) には触れない

### 書き出すエントリー

`startMs` の昇順に並べ、1 件ごとに次の順で書きます。

```
CHAPTER001=00:00:00.000
CHAPTER001NAME=Intro
CHAPTER001URL=https://example.com/
CHAPTER002=00:00:15.000
CHAPTER002NAME=Creating a new production
```

- 番号は **001 始まり** の 3 桁ゼロ埋め。読んだときの番号や `id` は引き継がず、振り直す
- キーは大文字
- 時刻は `HH:MM:SS.mmm` 固定。時、分、秒は 2 桁、ミリ秒は 3 桁のゼロ埋め。100 時間以上は時の桁が増える
- `title` がなければ `NAME` を、`url` がなければ `URL` を書かない
- `endMs` / `picture` は書かない。`subChapters` は平坦化する
- 件数は先頭から **999 件** で打ち切る (001 始まりで 3 桁に収まる数)

番号を 001 始まりにするのは仕様の例にあわせるためです。000 始まりのファイルの chapter を変更して書き戻すと番号が 1 つずれますが、時刻と title は変わりません ([スコープ](../scope.md) の決定事項)。

`getChapterSupport` の `maxCount` には 999 を返します ([chapter モデル](chapter-model.md))。

### エントリーの位置

chapter のエントリーは、tag のフィールドと保持したエントリーのあとに置きます。`tagDataToVorbisComment` に渡す `preserveEntries` の末尾へ足す形で、歌詞と同じ経路です。comment の総数は writer が全エントリーから数えるため、ATL.NET のような件数の不一致は起きません。

## ファイル配置

```
packages/core/src/extras/chapter/converters/
  vorbisCommentToChapters.ts     エントリーの一覧 → ChapterInfo[]
  chaptersToVorbisComment.ts     ChapterInfo[] → エントリーの一覧
  parseChapterTimecode.ts
  formatChapterTimecode.ts
packages/core/src/extras/vorbisCommentExtras/
  isChapterKey.ts                正規表現による判定 (reader / writer 共用)
  matchesVorbisCommentChapters.ts  渡された chapter がファイルと同じかの判定 (writer 共用)
```

## テスト

- 番号: 000 始まり、001 始まり、桁数違い、欠番、時刻順と番号順の不一致
- キー: 小文字、`NAME` のみ、`CHAPTERS`、4 桁の番号
- 時刻: 小数部なし、1 桁、2 桁 (`.50` が 500 ms)、4 桁以上、`,` 区切り、時の省略、不正な値
- 書き出し: ミリ秒が 10 から 99 の値の round-trip (1050 ms が `00:00:01.050`)
- 変更のない chapter: 読んだ chapter をそのまま渡すと、表記の揺れたエントリーと解釈できないエントリーがそのまま残る。1 件でも変えると振り直す
- 置き換え: chapter 指定時に古いエントリーが残らない。未指定時にそのまま残る。chapter 以外のエントリー (歌詞、画像、未知のキー) が書き込み後も残る
- FLAC / Ogg Vorbis / Opus のそれぞれで round-trip
