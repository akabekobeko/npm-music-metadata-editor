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
- title の長さが atom の残りを超えたら、そこで打ち切る
- 開始時刻は `Math.round(value / 10000)` でミリ秒にする。64 bit の値は `bigint` で読み、ミリ秒にしてから `number` にする

## QuickTime の読み取り

1. `moov` 直下の全 `trak` について、`tkhd` の track_ID、`hdlr` の handler type、`mdhd` の timescale を集める
2. `tref` / `chap` を持つ track を先頭から探し、最初に見つかった `chap` の ID 一覧を使う
3. 一覧の ID のうち、handler type が `text` である最初の track を title の track とする。なければ chapter なし
4. 一覧の ID のうち、`stsd` の sample entry が `jpeg` である track を chapter 画像の track として記録する。画像の sample は読まない
5. `stts` / `stsc` / `stsz` / `stco` (または `co64`) から、sample ごとの長さ、offset、サイズを求める
6. sample を読む。先頭 2 バイトが title の長さ、続くバイト列を UTF-8 として復号する。後続の `encd` は読まない
7. 開始時刻は長さの累計、終了時刻は開始 + 長さ。tick からミリ秒へは `Math.round(ticks * 1000 / timescale)`

次の場合は chapter なしとして扱い、`Warning` を付けます。

- 必要な atom (`mdhd` / `stts` / `stsc` / `stsz` / `stco` か `co64`) が欠けている
- timescale が 0
- sample の範囲がファイルの外にはみ出す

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
- 選択を切り替えるオプションは設けません ([スコープ](../scope.md) の決定事項)

採用した一覧には [chapter モデル](chapter-model.md) の補完 (`endMs` と `id`) を適用します。Nero の最後の chapter の `endMs` には、`mvhd` から求めた `durationMs` を使います。

## 上限

外部入力の件数とサイズをそのまま信用しません。

| 項目 | 上限 | 超えたとき |
| --- | --- | --- |
| Nero の件数 | 255 (形式上の最大) | — |
| QuickTime の sample 数 | 10,000 | 打ち切って `Warning` |
| title 1 件のバイト数 | 65,535 (長さが 2 バイトのため形式上の最大) | — |
| `stts` / `stsc` のエントリー数 | atom の payload の大きさから求まる数 | 宣言された数が payload を超えたら chapter なし |

sample 数の上限は定数 (`MAX_QUICKTIME_CHAPTERS`) にまとめます。ATL.NET のテスト データの最大は 260 件です。

## Warning

`Warning` の `code` は既存の体系にあわせて実装時に決めます。内容は次の 4 種類です。

- 両形式の内容が食い違う (採用した形式を示す)
- chapter の構造が壊れていて読めない、または途中で打ち切った
- 上限を超えたため打ち切った
- chapter 画像の track がある (画像は読まれず、chapter を書き換えると失われる)

最後の `Warning` は専用の `code` にします。CLI と GUI は、保存の前にこれを見て上書きの確認を出します ([MP4 chapter の書き込み](mp4-write.md) の「既存の chapter 画像の保護」)。採用した形式が Nero であっても、画像の track があれば付けます。

## ファイル配置

```
packages/core/src/extras/mp4Extras/
  readMp4Lyrics.ts            既存
  readNeroChapters.ts
  readQuickTimeChapters/
    readQuickTimeChapters.ts
    collectTracks.ts          track_ID / handler / timescale
    readSampleTable.ts        stts / stsc / stsz / stco / co64
  selectMp4Chapters.ts
```

`collectTracks` と `readSampleTable` の結果 (chapter track の `trak`、sample の範囲) は writer も使うため、`ParsedMp4` に載せるか、writer から同じ関数を呼びます。どちらにするかは実装時に決めます。

## テスト

- Nero: version 0 / 1、0 件、255 件、title が空、title の長さが残りを超える入力
- QuickTime: `stco` / `co64`、`moov` が末尾、`chap` の参照先が前に並ぶ、`encd` なし、sample がファイル外、chapter 画像の track の検出
- 優先順位の 4 通りと、食い違いの `Warning`
- フィクスチャーは `scripts/fixtures/mp4.ts` で生成する。Phase 4 の writer ができたあとは、書いたものを読み戻す round-trip も加える
