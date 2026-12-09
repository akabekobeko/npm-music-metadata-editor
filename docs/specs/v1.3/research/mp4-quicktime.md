# MP4 の QuickTime chapter

QuickTime 形式の chapter は、title を sample として持つ **text track** です。音声の track が `tref` atom でこの track を参照します。Apple 製のアプリ (Music、Books、Podcasts) が読むのはこの形式です。

内容は ATL.NET の実装の読解と、ISO BMFF の sample table の一般的な構造にもとづきます。FFmpeg 側の text track の読み書き (`mov_read_chapters` / `mov_create_chapter_track`) は、Phase 3 の実装時に原文と突き合わせました。差は「FFmpeg との差」にまとめます。

## 全体の構造

```
moov
├─ mvhd                      next_track_ID を持つ
├─ trak  (音声)
│  ├─ tkhd                   track_ID = 1
│  ├─ tref
│  │  └─ chap                [2]        chapter track の track_ID の一覧
│  └─ mdia ...
├─ trak  (chapter の title)
│  ├─ tkhd                   track_ID = 2
│  └─ mdia
│     ├─ mdhd                timescale
│     ├─ hdlr                handler type = "text"
│     └─ minf
│        ├─ gmhd             gmin + text
│        ├─ dinf / dref
│        └─ stbl
│           ├─ stsd          sample entry "text"
│           ├─ stts          sample ごとの長さ
│           ├─ stsc          sample と chunk の対応
│           ├─ stsz          sample ごとのサイズ
│           └─ stco / co64   chunk のファイル内 offset
└─ udta
mdat                         音声の sample と、title の sample
```

## 参照のたどり方

1. 各 `trak` の `tref` を見て、子の `chap` を探す。`chap` の中身は 4 バイト big endian の track_ID の並び。`tref` の子は拡張サイズ (size = 1 と 64 bit の `largesize`) や size = 0 (親の末尾まで) の box でも読む
2. その ID を持つ `trak` のうち、`hdlr` の handler type が `text` のものが title の track
3. 同じ `chap` が指す別の track に、`stsd` が `jpeg` の video track がある場合は chapter 画像の track (v1.3 では扱わない)

`chap` が指す track が、参照元の track より前に並ぶファイルもあります。ATL.NET はこの場合に読み直しのログを出しますが、読み直す処理は見当たりませんでした。v1.3 は先に全 track を集めてから参照を解決します。

## 時刻

- chapter 1 件が sample 1 件に対応し、sample の長さが chapter の長さ
- `stts` は「sample 数、1 sample の長さ」の組の並び。長さの単位は `mdhd` の timescale (1 秒あたりの tick 数)
- 開始時刻は先行する sample の長さの累計。**先頭の chapter は常に 0 秒始まり**になる
- 終了時刻は開始 + 長さ。最後の chapter の終了は全 sample の長さの合計
- `edts` (edit list) による時刻のずらしは ATL.NET も適用していない

## title の sample

sample 1 件のバイト列です。

| 項目 | サイズ | 内容 |
| --- | --- | --- |
| title の長さ | 2 | big endian のバイト数 |
| title | 可変 | UTF-8 |
| `encd` atom | 12 | `00 00 00 0C` `65 6E 63 64` `00 00 01 00`。文字コードが UTF-8 であることを示す。ないファイルもある |

- ATL.NET は title を UTF-8 としてだけ読み、`encd` は長さの外にあるため読み飛ばす
- FFmpeg は title の先頭 2 バイトが UTF-16 の BOM (`FE FF` / `FF FE`) なら UTF-16 として、それ以外は UTF-8 として読む。`encd` は見ない。v1.3 も同じ判定にする

## sample の位置

sample のバイト列は `mdat` の中にあり、位置は sample table から計算します。

1. `stsc` を展開して、各 sample が何番目の chunk に入るかを決める
2. `stco` (32 bit) か `co64` (64 bit) から chunk の先頭 offset (ファイル先頭からの絶対位置) を得る
3. `stsz` のサイズを chunk 内で積算して、sample の先頭 offset を得る

offset が絶対位置であるため、`mdat` より前の領域の大きさが変わると、すべての track の `stco` / `co64` を補正する必要があります。core の MP4 writer は `moov` の大きさの変化についてこの補正をすでに行っています。

## FFmpeg との差

FFmpeg の `mov_read_chap` / `mov_read_chapters` / `mov_create_chapter_track` を読んで確かめた内容です。実行しての確認はしていません。

| 箇所 | FFmpeg | v1.3 |
| --- | --- | --- |
| `chap` の選び方 | 最後に読んだ `chap` の一覧を使う | 最初に見つかった `chap` の一覧を使う (ATL.NET と同じ) |
| title の track の判定 | 参照先が video でなければ、handler を問わず title として読む | handler type が `text` の track だけを title として読む |
| chapter 画像の track の判定 | 参照先が video なら、sample entry を問わず画像として扱う | sample entry が `jpeg` の track だけを画像の track とする |
| title の長さが sample を超える | その chapter を飛ばす | sample の末尾までに切り詰めて読む |
| 終了時刻 | 次の sample の開始。最後は track の長さ | 開始 + sample の長さ |
| 書き込む timescale | movie の timescale と 1000 の小さいほう | — (Phase 4) |
| 書き込む sample | 長さ 2 バイト + title + `encd` 12 バイト | — (Phase 4) |

## 持てる情報

- 開始、終了 (長さとして)、title
- 画像は別 track、URL は別の仕組み (`href`) で、いずれも v1.3 の対象外
- 件数の上限は形式上ない。ATL.NET のテスト データには 260 件のファイルがある

## 実ファイルでの形

ATL.NET のテスト データを解析した結果です。

| ファイル | 構造 |
| --- | --- |
| `chapters_QT.m4v` | 音声 track の `chap` が `[2, 2]`、text track の timescale は 44100、`mdat` が 3 つ、`moov` はファイル末尾 |
| `2tracks_QTchaps.m4a` | 音声 track の ID が 2、text track の ID が 3 (timescale 1000)。`udta` に `chpl` も持つ |
| `chapters_260qt255nero.m4a` | QuickTime 260 件と Nero 255 件を両方持つ |

`moov` が末尾にあるファイル、`mdat` が複数あるファイル、両形式を持つファイルは実在するものとして扱います。

## 参考

- [Apple: QuickTime File Format](https://developer.apple.com/documentation/quicktime-file-format)
- [FFmpeg: libavformat/mov.c](https://github.com/FFmpeg/FFmpeg/blob/master/libavformat/mov.c) の `mov_read_chap`
- [ATL.NET の実装](atl-net.md)
