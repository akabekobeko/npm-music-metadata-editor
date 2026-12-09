# MP4 の Nero chapter

Nero 形式の chapter は `moov.udta.chpl` atom に一覧として入ります。公開の規格書はなく、実装が事実上の仕様です。ここでは FFmpeg の読み取り実装 (`mov_read_chpl`) を基準にします。

## レイアウト

atom の header (size 4 バイト + type `chpl` 4 バイト) のあとは次のとおりです。数値はすべて big endian です。

| 項目 | サイズ | 内容 |
| --- | --- | --- |
| version | 1 | `0` か `1` |
| flags | 3 | `0` |
| (不明) | 4 | **version が 0 以外のときだけ存在する**。FFmpeg のコメントは `???` |
| chapter 数 | 1 | 最大 255 |
| chapter × N | 可変 | 下表 |

chapter 1 件の内容です。

| 項目 | サイズ | 内容 |
| --- | --- | --- |
| 開始時刻 | 8 | 100 ナノ秒単位 (1 秒 = 10,000,000)。ミリ秒へは 10,000 で割る |
| title の長さ | 1 | バイト数。最大 255 |
| title | 可変 | 終端なしのバイト列。実ファイルでは UTF-8 |

## 持てる情報

- 開始時刻と title だけです。終了時刻、URL、画像は持てません
- 終了時刻は「次の chapter の開始」、最後の chapter は曲の長さで補います
- title は 255 バイトまで、件数は 255 件までです

## 実装ごとの差

| 実装 | 読み取り | 書き込み |
| --- | --- | --- |
| FFmpeg | version を見て、0 以外なら 4 バイトを読み飛ばす。件数は 1 バイト | version 1。件数は 255 で打ち切り、title は 255 バイト以内に収まる UTF-8 の文字の境界で切る (`mov_write_chpl_tag`) |
| ATL.NET | version を見ない。「version + flags 4 バイト、予約 1 バイト、件数 4 バイト」と解釈する | version 1、予約 1 バイト、件数 4 バイト |

ATL.NET の解釈は、version 1 で件数が 255 以下なら FFmpeg と同じバイト位置になります (不明な 4 バイトの後ろ 3 バイトと件数 1 バイトを、4 バイトの件数として読んでいる)。version 0 のファイルでは位置がずれます。v1.3 は FFmpeg と同じく version を見て分岐します。

ATL.NET は設定で 255 件の上限を外せますが、件数の上位バイトを使うことになり、1 バイトとして読む実装とは互換がありません。v1.3 は常に 255 件で打ち切ります。

## 読み取りで注意する点

- title の長さが atom の残りを超える入力がありうる。残りのバイト数で検査し、超えたら読めた分までを返す
- 開始時刻が前の chapter 以下、または曲の長さ以上の入力がありうる。ATL.NET はこの chapter を飛ばすが、飛ばすときに title を読み進めないため後続がずれる (コードの読解による指摘で、実行しての確認はしていない)。v1.3 は必ず title まで読み進めてから採否を決める
- `udta` は `moov` 直下のものを使う。`trak` 配下の `udta` は対象外とする

## 参考

- [FFmpeg: libavformat/mov.c](https://github.com/FFmpeg/FFmpeg/blob/master/libavformat/mov.c) の `mov_read_chpl`
- [FFmpeg: libavformat/movenc.c](https://github.com/FFmpeg/FFmpeg/blob/master/libavformat/movenc.c) の `mov_write_chpl_tag`
- [ATL.NET の実装](atl-net.md)
