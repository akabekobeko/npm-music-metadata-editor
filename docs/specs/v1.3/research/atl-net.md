# ATL.NET の実装

参考実装 [ATL.NET](https://github.com/Zeugma440/atldotnet) の chapter 処理の調査結果です。対象は `ATL/Entities/ChapterInfo.cs`、`ATL/Entities/TagData.cs`、`ATL/AudioData/IO/MP4.cs`、`ATL/AudioData/IO/VorbisTag.cs`、`ATL/Settings.cs` と、対応するテストです。

「踏襲しない点」はコードの読解による指摘です。ATL.NET を実行しての確認はしていません。

## データ モデル

`ChapterInfo` の主なフィールドです。

| フィールド | 内容 |
| --- | --- |
| `StartTime` / `EndTime` | ミリ秒 (`uint`) |
| `StartOffset` / `EndOffset` / `UseOffset` | バイト位置での指定。ID3v2 のみ |
| `Title` / `Subtitle` | `Subtitle` は ID3v2 のみ |
| `Url` | 説明と URL の組。ID3v2 と Vorbis Comment |
| `Picture` | ID3v2 と MP4 |
| `UniqueID` / `UniqueNumericID` | ID3v2 の Element ID、Vorbis Comment の番号 |
| `Format` | 読み取り元 (`QT` / `Nero` / `Native`) |

書き込みの前に `TagData.Cleanup` が次を行います。

- 開始時刻で並べ替える
- 各 chapter の終了時刻を、次の chapter の開始時刻で上書きする (chapter 間の隙間は保持されない)
- 最後の chapter の終了時刻が 0 なら曲の長さにする

chapter の一覧は丸ごと差し替えで、`null` なら既存を保持します。本ライブラリーの `WriteOptions.chapters` と同じ規則です。

## MP4 の設定

| 設定 | 既定 | 内容 |
| --- | --- | --- |
| `MP4_createNeroChapters` | `true` | `chpl` がなければ作る |
| `MP4_createQuicktimeChapters` | `true` | chapter track がなければ作る |
| `MP4_keepExistingChapters` | `true` | 作成を無効にしていても、既存の形式は書き直す |
| `MP4_capNeroChapters` | `true` | `chpl` を 255 件で打ち切る |
| `MP4_readChaptersFormat` | `0` | 0: QuickTime 優先 (Nero のほうが多ければ Nero)、1: QuickTime のみ、2: Nero 優先、3: Nero のみ |

既定では **両形式を書き、QuickTime を優先して読みます**。両形式の比較は件数だけで、title や時刻は比べません。

## MP4 の書き込み方式

v1.3 の QuickTime 形式の書き込みは、この方式を踏襲します ([MP4 chapter の書き込み](../architecture/mp4-write.md))。

- 新しい chapter track の `trak` は `moov.udta` の直前に置く
- title の sample は、**最初の `mdat` の payload の先頭** に挿入する。既存の QuickTime chapter があれば、その範囲を置き換える
- 音声 track に `tref` / `chap` を追加する。既存の `chap` は置き換える
- 既存 track の `stco` / `co64` は、エントリーごとに補正対象として登録し、レイアウト確定後に書き直す
- `mvhd` の `next_track_ID` を更新する
- text track の timescale は 1000、`stts` は chapter ごとに 1 エントリー、`stsc` は全 sample を 1 chunk にまとめる、`stco` は常に 32 bit
- chapter の一覧が空なら、`trak`、`tref` / `chap`、`chpl`、sample のバイト列をすべて取り除く。テストは削除後のファイル サイズが元に戻ることを確認している
- chapter の sample が連続していない (音声と交互に並ぶ) ファイルは書き込みを諦め、ログを出す

## 踏襲しない点

| 箇所 | 内容 | v1.3 の方針 |
| --- | --- | --- |
| `chpl` の version | version を見ずに固定の位置で読む | version で分岐する ([Nero chapter](mp4-nero.md)) |
| `chpl` の読み飛ばし | 不正な chapter を飛ばすとき title を読み進めず、後続がずれる | title まで読んでから採否を決める |
| `chpl` の title の切り詰め | 255 バイトで切るため、UTF-8 の文字の途中で切れうる | 文字の境界で切る |
| `co64` の読み取り | 4 バイトのバッファーへ 8 バイトを読む | 64 bit として読む |
| 新しい track の ID | 走査した track の数から決めるため、既存の ID と重なりうる | 既存の最大の ID + 1 |
| 既存の `tref` に `chap` がない場合 | `chap` が追加されない | `tref` に `chap` を追記する |
| `chap` の参照先が前にある場合 | 読み直しの処理がない | 全 track を集めてから解決する |
| 優先順位の設定 2 | 「Nero 優先」だが、件数が等しいときしか Nero を選ばない | 設定を設けず、規則を 1 つにする |
| Vorbis Comment の件数 | chapter のフィールドが comment 数に加算されない。読み手が末尾のフィールドを取りこぼす可能性がある | 全エントリーを数える (既存の writer の仕組みに載せる) |
| Vorbis Comment の時刻 | ミリ秒をゼロ埋めしない。1050 ms が `00:01.50` になり、読み戻すと 1500 ms になる | `HH:MM:SS.mmm` 固定で書く |
| Vorbis Comment のキー | 数字のないキー (`CHAPTERS` など) で例外になりうる | 正規表現に合うキーだけを chapter とする |
| chapter 画像の補完 | 画像のない chapter に 1×1 の黒い JPEG を書く | v1.3 は画像を書かない。既存の画像はオプションなしでは上書きしない |
| 連続していない sample | ログを出して QuickTime 側の書き込みを諦める | `MmeError` を投げ、ファイルを変更しない |
| `stco` の幅 | 常に 32 bit | 2^32 以上なら `co64` |

## 他フォーマット

| フォーマット | ATL.NET の対応 |
| --- | --- |
| ID3v2 | 読み書き (`CHAP` / `CTOC`) |
| Matroska (MKA) | 読み書き |
| Audible (AA) | 読み取りのみ |
| WMA / ASF | なし |
| APE | なし |
| FLAC の `CUESHEET` | なし (TODO コメントのみ) |

## テスト データ

ATL.NET の `ATL.unit-test/Resources/` にある chapter 付きのファイルです。本リポジトリーへ複写はせず、期待値の参考にします。

| ファイル | 内容 |
| --- | --- |
| `MP4/chapters_NERO.mp4` | Nero のみ。0 ms "Chapter One"、1139 ms "Chapter 2"、2728 ms "Chapter 003"、3269 ms "Chapter 四" |
| `MP4/chapters_QT.m4v` | QuickTime のみ。上と同じ 4 件 |
| `MP4/2tracks_QTchaps.m4a` | 両形式。音声 track の ID が 2 |
| `MP4/chapters_260qt255nero.m4a` | QuickTime 260 件、Nero 255 件 |
| `MP4/empty.m4a` | chapter なし。新規作成の元 |
| `OGG/chapters.ogg` / `chapters_0indexed.ogg` | 9 件。001 始まりと 000 始まり |

ミリ秒が 10 から 99 の値や、chapter を書いたあとに他のフィールドが残ることは、ATL.NET のテストでは確認されていません。v1.3 のテストではこの 2 点を含めます。
