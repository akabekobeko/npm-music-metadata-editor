# MP4 chapter の書き込み

MP4 / M4A / M4B へ chapter を書く仕様です。読み取りは [MP4 chapter の読み取り](mp4-read.md) を参照してください。

## 方針

- `options.chapters` が `undefined` なら chapter に一切触れない (v1.2 と同じ)
- 配列が渡されたら、既存の chapter を取り除いてから **Nero と QuickTime の両方** を書く。空配列なら取り除くだけ
- ただし、渡された chapter が **ファイルから読める chapter と同じ** なら chapter に触れない (「変更のない chapter」を参照)
- QuickTime 形式の書き方 (sample の配置、`trak` の中身) は **ATL.NET の方式を踏襲する**。実績のある配置にあわせ、再生アプリとの互換性の検証を減らす
- 既存の chapter 画像を失う書き込みは、オプションで明示されたときだけ行う

両方を書くのは、Apple 製のアプリが QuickTime だけを、一部の再生アプリが Nero だけを読むためです。形式を選ぶオプションは設けません。

## 変更のない chapter

`loadTrack` が返す `Track` は常に `chapters` を持つため、tag だけを変えて `saveTrack` へ渡すと chapter も渡されます。MP4 では書き直しが無害ではありません。title と時刻しか残らず、chapter 画像を持つファイルや sample が連続していないファイルでは保存全体が拒否されます。

そこで `writeMp4` は、渡された chapter を [読み取り](mp4-read.md) の結果と比べ、同じなら `chapters` が `undefined` のときと同じ経路を通ります。

- 比べるのは末端の chapter を `startMs` 順に並べたものの、開始・終了時刻 (ms に丸める) と title。title のないものと空文字は同じとみなす
- `id`、`url`、`picture`、階層は MP4 に書かれないので比べない
- 片方の形式しかないファイルに同じ内容を渡しても、もう片方の形式は足されない。足したい場合は一度空配列で消してから書く
- core の `saveTrack`、CLI、GUI のどの経路にも効く。CLI の `mme write` などは現状 `chapters` を渡しているが、この判定により chapter と画像には触れない
- Vorbis Comment の writer にも同じ判定がある ([Vorbis Comment chapter](vorbis-comment.md))

## 現在の writer

`writeMp4` は `moov` を作り直してファイルへ差し込み、`moov` の大きさの変化ぶんだけ全 track の `stco` / `co64` を補正します。変更箇所は `moov` の 1 つだけという前提です。

Nero は `udta` の子を足すだけなので、この枠組みに収まります。QuickTime は title の sample を `mdat` に置くため、変更箇所が `moov` と `mdat` の 2 つになります。

## Nero の書き出し

`chpl` を生成し、`buildUdtaAtom` で `udta` の子に加えます。既存の `chpl` は取り除きます。

- version 1、flags 0、不明の 4 バイトは 0、件数 1 バイト
- 開始時刻は `BigInt(Math.round(startMs)) * 10000n` を 8 バイトで書く
- title は UTF-8 で 255 バイトまで。超える場合は文字の境界で切る
- 件数は先頭から 255 件で打ち切る
- chapter が 0 件なら `chpl` を書かない
- `udta` の末尾に置く。`meta` より後ろになる (下の「`udta` の子の順序」)

### `udta` の子の順序

`buildUdtaAtom` は、`udta` の子を元の順序のまま残します。

- `meta` は元の位置で置き換える。`meta` がなければ末尾に足す。`meta` が複数あれば、最初の位置に 1 つだけ残す
- 新しい `chpl` は末尾に置く
- 書き換えない `chpl` は、元の位置に残す

`chpl` を `meta` より前に置かない理由は CoreAudio です。CoreAudio は、`udta` の中で `meta` より前にほかの atom があると `meta` を読みません。`afconvert` が書いた AAC のファイルは gapless の情報を `meta` の `iTunSMPB` だけで持つため、`chpl` を前に置くと remainder が使われず、末尾の encoder padding がデコードされます (issue #131)。`meta` の前の atom を `free` に変えても同じで、`meta` を先頭に戻すと解消します。

v1.2 までは `meta` を常に末尾へ移していました。`meta` の後ろにほかの atom を持つファイルでは、tag だけの書き込みでも同じ問題が起きていたため、元の位置で置き換える形に改めています。

## QuickTime の書き出し

### 追加するもの

| 対象 | 内容 |
| --- | --- |
| chapter track の `trak` | `moov` の子として、`udta` の直前に置く。`udta` がなければ末尾 |
| 音声 track の `tref` / `chap` | 最初の音声 track (`hdlr` が `soun`) に追加する。`tref` があれば `chap` を追記する。`chap` があれば、新しい chapter track の ID を先頭に置き、取り除かない track の ID をその後ろに残す。音声 track がなければ、それまで `chap` を持っていた track、それもなければ最初の track |
| `mvhd` の `next_track_ID` | 元の値が「全 track の最大の ID + 1」なら、書き込み後もその関係を保つ (chapter track を消せば下がる)。それ以外は、足りないときだけ引き上げる |
| title の sample | **最初の `mdat` の payload の先頭** に挿入する |

chapter track の ID は、取り除く chapter の track を除いた全 track の track_ID の最大 + 1 です。差し替えでは元の ID に戻るのが普通です。参照する track が 1 つもないファイルは `MmeError` を投げます。最大の ID が 32 bit の上限で、空きがない場合も同じです。

### sample の配置

ATL.NET と同じ配置です。

- 既存の QuickTime chapter がない場合: 最初の `mdat` の payload の先頭に、全 chapter の sample を連続して挿入する
- 既存の QuickTime chapter がある場合: その sample が占める範囲を、新しい sample で置き換える。どの `mdat` にあってもその位置のまま
- `mdat` の header の size を、増減したバイト数だけ更新する。64 bit の拡張 size を使う `mdat` はその値を、size が 0 (ファイル末尾まで) の `mdat` は 0 のままにする
- 32 bit の size に収まらなくなる `mdat` は `MmeError` を投げる (拡張 size への変換はしない)
- `mdat` がないファイルは対象外とし、`MmeError` を投げる
- `moof` を持つ fragmented MP4 は、`mdat` を書き換える場合に `MmeError` を投げる。fragment 内の offset を補正しないため
- 既存の chapter track の sample table が読めない、または sample が 0 件の場合は、範囲が分からないので `trak` だけを落とし、新しい sample は最初の `mdat` の先頭へ挿入する。古い sample のバイト列は参照されないまま残る。[読み取り](mp4-read.md) の上限 (10,000 件) を超える table も同じ

挿入によって、それより後ろにある音声の sample はすべて後ろへずれます。補正は「offset の補正」を参照してください。

### 連続していない sample

既存の chapter の sample が連続していない (音声の sample と交互に並ぶ) ファイルは、範囲を 1 つとして置き換えられません。ATL.NET はログを出して QuickTime 側の書き込みを諦めます。

本ライブラリーは `MmeError` を投げ、ファイルを変更しません。Nero だけを書き換えると、[読み取り](mp4-read.md) が優先する QuickTime 側に古い chapter が残り、編集が反映されないように見えるためです。

### 他の track と重なる sample

sample の範囲は chapter track の sample table から求めるため、壊れたファイルや細工されたファイルでは音声を指していることがあります。そのまま取り除くと音声が失われ、書き込みは成功を返します。次のどれかに当たる場合は `MmeError` (`unsupported-feature`) を投げ、ファイルを変更しません。

- title の sample の範囲と、chapter 画像の sample の範囲が重なる
- 取り除く・置き換える範囲が、残す track の chunk と重なる
- 挿入点が、残す track の chunk の内側にある

残す track の chunk の範囲は `stco` / `co64`、`stsc`、`stsz` (または `stz2`) から求めます。大きさを求められない chunk は、ファイルの末尾まで続くものとして扱います。その chunk の先頭より後ろを変更する書き込みは、安全を確かめられないため拒否します。sample を 1 つも持たない track の chunk は空として扱います。

この検査が見るのは、各 track の `stbl` 直下にある chunk offset 表 1 つだけです。それ以外の場所に表があると、track の本当のデータの位置を見落とします。そのため `mdat` の中を変更する書き込みでは、次のファイルも拒否します (v1.3.0 の security review での修正)。

- 残す track の `stbl` に `stco` / `co64` が 2 つ以上ある
- sample を持つ残す track の `stbl` に `stco` / `co64` がない
- track の `stbl` 直下以外の場所に `stco` / `co64` がある (同じ `trak` の 2 つ目の `mdia` / `minf` / `stbl`、`moov` 直下、`udta` の下、2 つ目の `moov`、top level、取り除く chapter track の中の入れ子)

atom として解析しない場所 (container として扱わない atom の中) に置かれた表は見つけられません。その表を使う reader がある場合の扱いは、security review の記録に残しています。

### trak の中身

ATL.NET が書く内容にあわせます。

| atom | 内容 |
| --- | --- |
| `tkhd` | version 0、flags 7 (enabled、in movie、in preview)。track_ID、duration (movie の timescale)、layer 2 |
| `mdia` / `mdhd` | version 0。timescale 1000、duration は全 chapter の長さの合計、language は `und` (`0x55C4`) |
| `mdia` / `hdlr` | handler type `text`、name は `Chapter titles` |
| `minf` | `gmhd` (`gmin` + `text`)、`dinf` / `dref` (自己参照の `url ` 1 件) |
| `stbl` / `stsd` | `text` の sample description 1 件 |
| `stbl` / `stts` | chapter ごとに 1 エントリー (sample 数 1、長さ `endMs - startMs`) |
| `stbl` / `stsc` | 1 エントリー。全 sample を 1 つの chunk にまとめる |
| `stbl` / `stsz` | sample ごとのサイズ (`2 + title のバイト数 + 12`) |
| `stbl` / `stco` | 1 エントリー。sample の先頭の offset |

- sample は「長さ 2 バイト、UTF-8 の title、`encd` atom 12 バイト」です
- 各 atom の固定部分のバイト列は ATL.NET の `writeQTChaptersTrack` を基準にします
- 既存の chapter track が `edts` を持つ場合、ATL.NET はそのまま書き戻します。本ライブラリーも引き継ぎますが、`elst` の `media_time` は元の track の timescale の単位なので、新しい track の timescale (1000) へ換算します。換算できない `elst` (元の timescale が読めない、未知の version、途中で切れている) は引き継ぎません

ATL.NET と変える点は次のとおりです。

| 項目 | ATL.NET | 本ライブラリー |
| --- | --- | --- |
| chunk offset | 常に 32 bit の `stco` | offset が 2^32 以上なら `co64` |
| 新しい track の ID | 走査した track の数から決める | 残る track の最大の ID + 1 |
| `tkhd` / `mdhd` の作成・更新時刻 | 書き込み時の現在時刻 | `mvhd` の作成・更新時刻。同じ入力から同じバイト列を得るため |
| `tkhd` の duration | そのまま書く | 32 bit に収まらなければ上限に丸める |
| title の長さ | 制限なし (長さの 2 バイトがあふれる) | UTF-8 で 65,535 バイトまで。文字の境界で切る |
| `edts` の引き継ぎ | そのまま書き戻す | `media_time` を timescale 1000 へ換算する |

全 chapter の長さの合計が 32 bit の `mdhd` duration (約 49.7 日) を超える場合は `MmeError` (`invalid-tag`) を投げます。

### 時刻の制約

QuickTime 形式は開始時刻を持たず、sample の長さの累計で決まります。扱いは ATL.NET と同じです。

- 先頭の chapter の `startMs` が 0 でない場合もそのまま書く。読み戻すと 0 始まりになる。Nero 側には正しい開始時刻が残る
- chapter の間に隙間 (前の `endMs` と次の `startMs` の差) がある場合、前の chapter の長さを次の `startMs` まで延ばして書く
- 長さが 0 以下になる chapter は 1 ms にする

## 既存の chapter 画像の保護

QuickTime 形式は chapter ごとの画像を別の video track で持てます。v1.3 は chapter 画像を書けないため、chapter を書き換えると画像の track を取り除くことになり、画像が失われます。title と画像は sample の順序で対応しており、title だけを書き換えて画像を残すことはできません。

この上書きを行うかどうかを、呼び出し側が選べるようにします。

```ts
// WriteOptions (src/types.ts) に追加
/**
 * Allow replacing chapters when the file already carries chapter pictures
 * that this library cannot write back (MP4 QuickTime picture track). The
 * pictures are removed. Defaults to `false`: the write is rejected instead.
 */
overwriteChapterPictures?: boolean;
```

| 条件 | 動作 |
| --- | --- |
| `chapters` が `undefined` | オプションに関わらず、chapter と画像に触れない |
| `chapters` あり、ファイルに chapter 画像の track がない | オプションに関わらず書き込む |
| `chapters` あり、画像の track があり、`overwriteChapterPictures` が `true` | 画像の track と `chap` の参照、画像の sample を取り除いて書き込む |
| `chapters` あり、画像の track があり、`false` か未指定 | **`MmeError` を投げ、ファイルを変更しない** |

- 空配列 (全削除) も「`chapters` あり」に含みます
- 拒否するときは chapter だけを飛ばさず、保存全体を失敗にします。同じ呼び出しの tag の変更も書きません。一部だけ書かれた状態を作らないためです
- `MmeError` の `code` は **`chapter-pictures-present`** です。CLI と GUI はこれを見て案内を出します。sample が連続していないなど、ほかの理由による拒否は `unsupported-feature` です
- 画像の track があることは、読み取り時の `Warning` でも分かります ([読み取り](mp4-read.md))。呼び出し側は保存の前に判定できます
- MP4 以外のフォーマットではこのオプションを無視します。ID3v2 は chapter 画像を書けるため失われません
- `saveTrack` も同じオプションを受け取り、`writeMetadata` へ渡します

CLI と GUI での見せ方は [CLI の chapter コマンド](../features/cli-chapter.md) と [GUI の Chapters ダイアログ](../features/gui-chapters-dialog.md) を参照してください。

## 既存の chapter の取り除き

chapter を書き換える前に、既存のものを次のとおり取り除きます。

| 対象 | 処理 |
| --- | --- |
| `chpl` | `udta` から落とす |
| chapter の text track | `trak` を `moov` から落とす。[読み取り](mp4-read.md) が選ぶ 1 本だけでなく、どれかの track の `chap` が挙げる text track をすべて落とす。残すと、次の読み取りで古い chapter が現れるため。対象は、読み取りが見ない範囲 (`tref` の 2 つ目以降の `chap`、1 つの `chap` の 65 件目以降の ID) も含めて探す。`chap` を書き換えると残した ID の位置が前へ詰まり、読み取りの範囲に入ってくるため |
| `tref` / `chap` | 取り除く track の ID を `chap` から除く。`chap` が空になれば `chap` を、`tref` が空になれば `tref` も落とす。取り除かない track の ID は、新しい chapter track を参照する `chap` にも残す。title でも chapter 画像でもない track (動画の codec の track など) や、読み取りが見ない 65 件目以降の ID の track が、参照を失ってファイルに取り残されないようにするため |
| title の sample | 読み取りが選ぶ track の範囲を、新しい sample で置き換える (空配列なら 0 バイトで置き換える)。ほかの text track の sample は取り除く |
| chapter 画像の track と sample | `overwriteChapterPictures` が `true` のときだけ、`trak` と sample の範囲を取り除く。どの track の `chap` が挙げる画像の track も保護の対象。画像の track は sample entry が `jpeg` または `png ` のもの ([読み取り](mp4-read.md)) |

追加してから削除すると、ファイルは追加前の大きさに戻ります。ATL.NET のテストも同じ性質を確認しています。

## offset の補正

変更箇所が複数になるため、補正を一般化します。

- 現在の `buildOffsetRemap` は「変更された atom 1 つ」を前提にする。これを「挿入・削除・置換した範囲の一覧」から、元の offset を新しい offset へ写す関数にする
- 対象は残す全 track の `stco` / `co64`。`mdat` の先頭へ挿入すると、その `mdat` 以降の全 offset が挿入したバイト数だけ増える。`moov` が `mdat` より前にあれば、`moov` の大きさの変化も加わる
- 新しい chapter track の `stco` は、最終的なレイアウトが決まってから sample の先頭の位置を書く
- 補正後の offset が 32 bit に収まらない `stco` は、ATL.NET では考慮されていない。本ライブラリーはファイル全体をメモリーに載せるため実質的に起きないが、収まらない場合は `MmeError` を投げる

## 処理の順序

1. `parseMp4` と [読み取り](mp4-read.md) の関数で、既存の chapter の位置 (`chpl`、`trak`、`chap`、sample の範囲、画像の track) を得る
2. chapter 画像の track があり、上書きが許可されていなければ `MmeError`
3. 既存の sample が連続していない、または他の track のデータと重なるなら `MmeError`
4. 新しい `moov` を組み立てる (`ilst` の更新、`chpl`、chapter track、`tref`、`mvhd`)
5. ファイルを組み立てる (`moov` の置換、`mdat` 内の sample の挿入か置換、`mdat` の size の更新)
6. 全 `stco` / `co64` を補正し、chapter track の `stco` に確定した offset を書く

## テスト

- 追加、差し替え、削除のそれぞれで、読み戻した chapter が一致する
- 追加してから削除すると、ファイルが追加前とバイト単位で一致する
- chapter を指定しない保存で、既存の chapter がバイト単位で変わらない
- `moov` が先頭と末尾の両方、`mdat` が複数、拡張 size の `mdat`、既存の `tref` に `chap` がない、音声 track の ID が 1 でない
- 256 件以上 (Nero だけ打ち切られる)、title が 255 バイトを超える多バイト文字
- chapter 画像の track を持つファイル: オプションなしで拒否されファイルが変わらない、オプションありで画像の track が消える、`chapters` 未指定では画像が残る
- sample が連続していないファイルで拒否される
- chapter track の sample が音声の chunk や画像の sample と重なるファイルで拒否される
- chunk offset 表が track の `stbl` 直下以外にあるファイル、1 つの `stbl` に 2 つあるファイルで拒否される
- 音声の sample が挿入後も正しい位置を指す (補正前後で各 chunk の先頭のバイト列が一致する)
- 書いたファイルを外部の reader が読めること (下の「外部の reader での確認」)

### 外部の reader での確認

ffprobe での確認は **CI に載せます**。`pnpm compat:mp4` (`packages/core/scripts/compat/mp4Chapters.ts`) が実行時に ffmpeg で音声を生成し、chapter を書いて ffprobe に読ませます。確認用のファイルはリポジトリーへ取り込みません。再生アプリでの確認は手動です。

#### スクリプトが確かめること

- 入力: 60 秒の AAC。chapter なしは `moov` が末尾 / 先頭 × `.m4a` / `.m4b` の 4 件。ffmpeg が chapter を書いたものは、両形式 (`.m4a`)、QuickTime のみ (`.m4a`)、両形式で `moov` が先頭 (`.m4b`) の 3 件
- 操作: chapter なしの入力には追加 → 差し替え → 全削除、ffmpeg が書いた入力には差し替え → 全削除
- `ffprobe -v error -show_chapters -show_format` がエラーを出さず、件数・開始時刻・title が書いた chapter と一致する
- `chpl` を隠したコピーで QuickTime 形式だけを、`tref` / `chap` を隠したコピーで Nero 形式だけを ffprobe に読ませ、それぞれ一致する。ffprobe は両形式があると QuickTime 側で上書きするため、片方ずつ確かめる
- 音声が壊れていないこと: ffmpeg で最後までデコードした PCM の MD5 が、書き込み前と一致する

Nero のみのファイルは ffmpeg では作れないため、入力には含めません。生成したフィクスチャーの単体テストで確かめます。ffmpeg は `.m4b` でも major brand を `M4A ` で書きます。

#### CI に載せる判断

`.github/workflows/compat.yml` で、`packages/core/` の変更を含む push / Pull Request に限って実行します。`Test` とは別の workflow です。

| 観点 | 評価 |
| --- | --- |
| サイズ | リポジトリーは増えない。音声は実行時に生成し、npm の依存も足さない |
| 取得の負荷 | runner の image に ffmpeg は含まれておらず (Ubuntu 24.04 の image の一覧で確認)、`apt-get install --no-install-recommends ffmpeg` で入れる。`Test` と並行する別 job なので、既存の CI は遅くならない |
| ライセンス | Ubuntu の ffmpeg は GPL のビルドだが、CI で実行するだけで、再配布もリンクもしない。本パッケージの MIT ライセンスに影響しない |
| 版による揺れ | `ubuntu-latest` の更新で ffmpeg の版が変わる。照合するのは chapter の時刻と title、同じ実行内で生成した音声の MD5 だけなので、出力の細部の変化には左右されにくい |

採らなかった方法は次のとおりです。

| 方法 | 理由 |
| --- | --- |
| npm の `ffprobe-static` | 全 platform のバイナリーを含み、展開後 350 MB を超える |
| npm の `@ffprobe-installer/ffprobe` | 同梱の版が古く、バイナリーの出所を確かめにくい |
| 静的ビルドの直接取得 | 50 MB 超のダウンロードで、URL と版の管理が要る |
| ffmpeg を用意する third-party の action | 外部サイトからバイナリーを取得する action への依存が増える |

apt での導入に時間がかかりすぎる、版の違いで失敗が続くなどの問題が出た場合は、workflow を外して手動の手順 (`pnpm compat:mp4`) に戻します。

#### 再生アプリ

確認対象は次の 3 つです。`pnpm compat:mp4 --out <dir>` で残したファイルを開き、chapter の一覧、chapter を選んだときの再生位置、最後まで再生できることを確かめます。

| アプリ | 読む形式 | 対象 |
| --- | --- | --- |
| QuickTime Player (macOS) | QuickTime | `.m4a` / `.m4b` |
| Apple Books (macOS) | QuickTime | `.m4b` |
| VLC | Nero と QuickTime | `.m4a` / `.m4b` |

QuickTime Player と Apple Books は AVFoundation で読むため、AVFoundation (`AVAsset.loadChapterMetadataGroups`、`isPlayable`) での確認を機械的な代わりとして使えます。

#### 確認結果

2026-12 の確認結果:

| 確認 | 結果 |
| --- | --- |
| ffprobe / ffmpeg 9.1 (macOS) | `pnpm compat:mp4` の 76 項目がすべて一致。追加・差し替え・全削除、`moov` が先頭 / 末尾、`.m4a` / `.m4b`、形式ごとの読み取り、音声の MD5 を含む |
| AVFoundation | 上のスクリプトが書いた 18 件で、件数・開始時刻・終了時刻・title が一致。全削除したファイルは 0 件。どれも `isPlayable` は `true` |
| AVFoundation (QuickTime 形式の実装時) | ATL.NET のテスト データ 4 件と生成フィクスチャー 2 件に 3 件の chapter を書き、件数・開始時刻・title が一致。`afconvert` でデコードできた 2 件で、書き込み前・差し替え後・全削除後の PCM が一致 |
| 再生アプリでの目視 (macOS) | 上のスクリプトが書いたファイルを確認対象の再生アプリで開き、問題なし |

AVFoundation は最後の chapter を movie の終わりまで延ばして返します。chapter が音声の終わりより前で終わるファイルでは、`endMs` の比較に使えません。
