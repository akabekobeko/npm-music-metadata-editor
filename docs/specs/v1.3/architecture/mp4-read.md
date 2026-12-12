# MP4 chapter の読み取り

MP4 / M4A / M4B から chapter を読む仕様です。形式の詳細は [Nero chapter](../research/mp4-nero.md) と [QuickTime chapter](../research/mp4-quicktime.md)、書き込みは [MP4 chapter の書き込み](mp4-write.md) を参照してください。

## 流れ

`readMp4` は解析済みの atom tree から 2 形式を別々に読み、どちらかを選んで返します。

```
parseMp4 ──┬─ readNeroChapters       moov.udta.chpl
           └─ readQuickTimeChapters  tref/chap → text track → sample
                     │
              selectMp4Chapters ──→ MetadataReadResult.chapters
```

どちらの reader も失敗で例外を投げず、読めた分と `Warning` を返します。

## Nero の読み取り

- `moov` 直下の `udta` の `chpl` を対象にする
- version が 0 以外なら、flags のあとの 4 バイトを読み飛ばす
- chapter ごとに開始時刻、title の長さ、title を読む。title は UTF-8 として復号する
- title の長さが atom の残りを超えたら、そこで打ち切る。件数より前に atom が終わる場合も同じで、読めた分までを返して `Warning` を付ける
- 件数が 1 以上なのに 1 件も読めなかった場合は、読めなかった形式として扱う (QuickTime との食い違いを判定しない)。件数 0 の `chpl` は読めたものとして扱う
- 開始時刻が前の chapter 以下の入力も捨てない。全件を読み、並べ替えは `selectMp4Chapters` の補完に任せる
- 開始時刻は `Math.round(value / 10000)` でミリ秒にする。64 bit の値は `bigint` で読み、ミリ秒にしてから `number` にする

## QuickTime の読み取り

1. `moov` 直下の全 `trak` について、`tkhd` の track_ID、`hdlr` の handler type、`mdhd` の timescale を集める
2. `tref` / `chap` を持つ track を先頭から探し、最初に見つかった `chap` の ID 一覧を使う
3. 一覧の ID のうち、handler type が `text` である最初の track を title の track とする。なければ chapter なし
4. 一覧の ID のうち、`stsd` の sample entry が静止画 (`jpeg` または `png `) である track を chapter 画像の track として記録する。画像の sample は読まない。それ以外の種類の track (動画の codec、字幕など) は chapter 画像として扱わない
5. `stts` / `stsc` / `stsz` / `stco` (または `co64`) から、sample ごとの長さ、offset、サイズを求める
6. sample を読む。先頭 2 バイトが title の長さ、続くバイト列を UTF-8 として復号する。後続の `encd` は読まない
   - title が UTF-16 の BOM (`FE FF` / `FF FE`) で始まる場合は UTF-16 として復号する。FFmpeg の `mov_read_chapters` と同じ判定
   - title の長さが sample のサイズを超える場合は、sample の末尾までに切り詰める
7. 開始時刻は長さの累計、終了時刻は開始 + 長さ。tick からミリ秒へは `Math.round(ticks * 1000 / timescale)`

次の場合は chapter なしとして扱い、`Warning` を付けます。

- 必要な atom (`mdhd` / `stts` / `stsc` / `stsz` / `stco` か `co64`) が欠けている
- timescale が 0
- sample の範囲がファイルの外にはみ出す
- sample table の内容が食い違う (`stts` や chunk が `stsz` の sample 数に足りない、`stsc` が先頭の chunk を指さない)

`chap` の参照先に text track がなくても、chapter 画像の track があればその ID は記録します。

`mdhd` は version 0 (32 bit) と version 1 (64 bit) の両方を読みます。`mvhd` を読む既存の `computeDurationMs` と同じ分岐です。

## 優先順位

| 状況 | 採用 |
| --- | --- |
| QuickTime のみ | QuickTime |
| Nero のみ | Nero |
| 両方あり、件数が同じか QuickTime が多い | QuickTime |
| 両方あり、Nero のほうが多い | Nero |

- ATL.NET の既定と同じ規則です。QuickTime は終了時刻を持ち、title の長さに上限がないため優先します
- Nero のほうが多い場合は、QuickTime 側が古いまま残ったファイルとみなします
- 両形式があり、件数か開始時刻が食い違うときは `Warning` を付け、採用した形式を message に書きます
  - 比べるのは両方を読めたときだけです。片方が壊れて読めなかった場合は、その破損の `Warning` だけを付けます
  - 開始時刻は昇順に並べて比べ、1 ms までの差は同じとみなします。2 形式は時刻の単位が違い (100 ns と text track の timescale)、同じ時刻でも丸めで 1 ms ずれるためです
- 選択を切り替えるオプションは設けません ([スコープ](../scope.md) の決定事項)

採用した一覧には [chapter モデル](chapter-model.md) の補完 (`endMs` と `id`) を適用します。Nero の最後の chapter の `endMs` には、`mvhd` から求めた `durationMs` を使います。

## 上限

外部入力の件数とサイズをそのまま信用しません。

| 項目 | 上限 | 超えたとき |
| --- | --- | --- |
| Nero の件数 | 255 (形式上の最大) | — |
| QuickTime の sample 数 | 10,000 | 打ち切って `Warning` |
| title 1 件のバイト数 | 65,535 (長さが 2 バイトのため形式上の最大) | — |
| `stts` / `stsc` / `stsz` / `stco` / `co64` のエントリー数 | atom の payload の大きさから求まる数 | 宣言された数が payload を超えたら chapter なし |
| `chap` 1 つから読む track_ID の数 | 64 | 超えた分は読まない。書き込みでは、超えた分の ID も `chap` に残す ([書き込み](mp4-write.md)) |
| sample のサイズの合計 | ファイルの大きさ | 超えたら chapter なし。同じ位置を指す sample を並べて、小さなファイルから巨大な title の一覧を作らせないため |

sample 数の上限は定数 (`MAX_QUICKTIME_CHAPTERS`) にまとめます。ATL.NET のテスト データの最大は 260 件です。

## Warning

`Warning` は次の 4 種類です。`code` の定数は `src/extras/mp4Extras/constants.ts` に置きます。

| `code` | `severity` | 内容 |
| --- | --- | --- |
| `mp4-chapter-mismatch` | `warn` | 両形式の内容が食い違う (採用した形式を message に示す) |
| `mp4-chapter-malformed` | `warn` | chapter の構造が壊れていて読めない、または途中で打ち切った |
| `mp4-chapter-truncated` | `warn` | 上限を超えたため打ち切った |
| `mp4-chapter-pictures` | `info` | chapter 画像の track がある (画像は読まれず、chapter を書き換えると失われる) |

`mp4-chapter-pictures` は専用の `code` で、core から `MP4_CHAPTER_PICTURES_WARNING_CODE` として公開します。CLI と GUI は、保存の前にこれを見て上書きの確認を出します ([MP4 chapter の書き込み](mp4-write.md) の「既存の chapter 画像の保護」)。採用した形式が Nero であっても、画像の track があれば付けます。読み取りでは何も失われないため `severity` は `info` です。

## ファイル配置

```
packages/core/src/extras/mp4Extras/
  readMp4Lyrics.ts            既存
  constants.ts                Warning の code
  types.ts                    reader の結果の型
  readNeroChapters.ts
  readQuickTimeChapters/
    readQuickTimeChapters.ts
    collectTracks.ts          track_ID / handler / timescale / chap / sample entry
    resolveChapterTracks.ts   chap から title の track と chapter 画像の track を決める
    readSampleTable.ts        stts / stsc / stsz / stco / co64
    types.ts
  selectMp4Chapters.ts
```

`collectTracks`、`resolveChapterTracks`、`readSampleTable` の結果 (chapter track の `trak`、sample の範囲) は writer も使います。`ParsedMp4` には載せず、**writer から同じ関数を呼びます**。`ParsedMp4` は tag の書き込みでも毎回作られるため、chapter を触らない書き込みに sample table の解析を持ち込まないためです。

## テスト

- Nero: version 0 / 1、0 件、255 件、title が空、title の長さが残りを超える入力
- QuickTime: `stco` / `co64`、`moov` が末尾、`chap` の参照先が前に並ぶ、`encd` なし、sample がファイル外、chapter 画像の track の検出
- 優先順位の 4 通りと、食い違いの `Warning`
- フィクスチャーは `scripts/fixtures/mp4.ts` で生成する。Phase 4 の writer ができたあとは、書いたものを読み戻す round-trip も加える

### 外部ツールが書いたファイルでの確認

生成したフィクスチャーは本ライブラリーの解釈で組み立てたものです。解釈そのものの誤りは、外部ツールが書いたファイルを読んで確かめます。**手動の手順** とし、CI には載せず、外部ツール製のファイルをリポジトリーへ取り込むこともしません。

- CI に載せない理由: ffmpeg の導入が要り、版によって出力が変わるため、失敗の原因が本ライブラリーにあるとは限らなくなる
- 取り込まない理由: 音声を含むファイルは大きく、他プロジェクトのテスト データは再配布の条件を個別に確かめる必要がある

MP4 の chapter の reader / writer を変えた PR では、次を実行して結果を PR に書きます。

```bash
# 無音の M4A と chapter の定義を用意する
ffmpeg -f lavfi -i anullsrc=r=44100:cl=mono -t 180 -c:a aac -b:a 32k silence.m4a
cat > chapters.txt <<'TXT'
;FFMETADATA1
[CHAPTER]
TIMEBASE=1/1000
START=0
END=15000
title=Intro
[CHAPTER]
TIMEBASE=1/1000
START=15000
END=111500
title=Creating a new production
[CHAPTER]
TIMEBASE=1/1000
START=111500
END=180000
title=終章 Outro
TXT

# 両形式 (ffmpeg の既定)、QuickTime のみ、moov が先頭
ffmpeg -i silence.m4a -i chapters.txt -map_metadata 1 -map_chapters 1 -c copy both.m4a
ffmpeg -i silence.m4a -i chapters.txt -map_metadata 1 -map_chapters 1 -c copy -movflags disable_chpl quicktime.m4a
ffmpeg -i silence.m4a -i chapters.txt -map_metadata 1 -map_chapters 1 -c copy -movflags faststart faststart.m4a

# 読み比べる
ffprobe -v error -show_chapters both.m4a
mme chapter list both.m4a
```

- `mme chapter list` の開始・終了時刻と title が `ffprobe -show_chapters` と一致し、`Warning` が出ないことを確かめる
- ffmpeg は `chpl` を version 1 で、text track を `encd` 付きで書く。Nero のみのファイルは ffmpeg では作れないため、生成したフィクスチャーで確かめる
- [ATL.NET のテスト データ](../research/atl-net.md) がローカルにある場合は、同じ表の期待値とも読み比べる

Phase 3 の実装時は、ATL.NET のテスト データ 4 件 (`chapters_NERO.mp4` / `chapters_QT.m4v` / `2tracks_QTchaps.m4a` / `chapters_260qt255nero.m4a`) を一時的に取得して読み、件数・開始時刻・title が [ATL.NET の実装](../research/atl-net.md) の表と一致することを確かめました。ffmpeg での手順は、この時点では実行していません。
