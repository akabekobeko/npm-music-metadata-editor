# chapter モデル

`ChapterInfo` とフォーマットの対応、正規化、対応状況の公開の仕様です。フォーマットごとの読み書きは [MP4 の読み取り](mp4-read.md)、[MP4 の書き込み](mp4-write.md)、[Vorbis Comment](vorbis-comment.md) を参照してください。

## 型は変えない

`ChapterInfo` (`id` / `startMs` / `endMs` / `title` / `url` / `picture` / `subChapters`) は v1.2 のままです。`Track.chapters` と `WriteOptions.chapters` の規則 (省略で保持、配列で差し替え、空配列で削除) も変えません。

`WriteOptions` には `overwriteChapterPictures` を 1 つ追加します。MP4 の既存の chapter 画像を失う書き込みを許可するオプションで、既定は拒否です ([MP4 chapter の書き込み](mp4-write.md))。

読み取り元の形式 (ATL.NET の `Format` に相当) は持ちません。MP4 でどちらの形式から読んだかは `Warning` で伝えます ([MP4 の読み取り](mp4-read.md))。

## フォーマットごとの対応

| フィールド | ID3v2 | MP4 (Nero) | MP4 (QuickTime) | Vorbis Comment |
| --- | --- | --- | --- | --- |
| `startMs` | 可 | 可 | 可 (先頭は 0 になる) | 可 |
| `endMs` | 可 | 不可 (補完) | 可 | 不可 (補完) |
| `title` | 可 | 可 (255 バイトまで) | 可 | 可 |
| `url` | 可 | 不可 | 不可 | 可 |
| `picture` | 可 | 不可 | 不可 (v1.3 の対象外。既存の画像は保護) | 不可 |
| `subChapters` | 不可 (平坦化) | 不可 (平坦化) | 不可 (平坦化) | 不可 (平坦化) |
| `id` | 保持 | 生成 | 生成 | 番号から生成 |
| 件数の上限 | 255 | 255 | なし | 999 |

「不可」のフィールドは書き込み時に落とします。エラーにはしません。呼び出し側は `getChapterSupport` で事前に分かります。

ここで落とすのは、呼び出し側が渡した `ChapterInfo` のフィールドです。**ファイルに既にある** MP4 の chapter 画像は別の扱いで、`overwriteChapterPictures` を指定しない限り書き込みを拒否します。

`AudioFormat` に `m4b` はありません。M4B は brand から `mp4` か `m4a` として解決され、MP4 と同じ経路を通ります。

## 読み取り時の補完

ID3v2 以外の reader は、次の規則で `ChapterInfo` を組み立てます。

- **並び**: `startMs` の昇順。同じ時刻は元の順序を保つ
- **`endMs`**: 形式が持たない場合は次の chapter の `startMs`。最後の chapter は `durationMs`。`durationMs` が分からない、または `startMs` 以下なら `startMs` と同じ値にする
- **`id`**: MP4 は `chp1`、`chp2` と 1 始まりの連番。Vorbis Comment はキーの番号をそのまま文字列にする (`CHAPTER001` なら `"001"`)
- **`title`**: 空文字列なら省略する

ID3v2 の reader は変えません。`CHAP` が持つ値をそのまま返します。

## 正規化関数

呼び出し側 (CLI、GUI) が、最小限の入力から書き込める形を作るための純関数を core から公開します。

```ts
// src/extras/chapter/normalizeChapters.ts
/** Chapter input where `id` and `endMs` may be left for the library to fill in. */
export type ChapterDraft = Omit<ChapterInfo, "id" | "endMs" | "subChapters"> & {
  readonly id?: string;
  readonly endMs?: number;
};

/**
 * Sort by `startMs`, fill a missing `endMs` from the next chapter (or
 * `durationMs` for the last one), and assign a unique `id` where missing.
 */
export const normalizeChapters = (args: {
  readonly chapters: readonly ChapterDraft[];
  readonly durationMs?: number;
}): ChapterInfo[] => { ... };
```

- `endMs` が与えられていればそのまま使う (ID3v2 では chapter 間の隙間を表現できる)
- 補う `id` は `chp<n>`。既存の `id` と重なる番号は飛ばす
- 検証はしない。不正な値の扱いは次節

## 書き込み時の検証

writer は `options.chapters` を受け取ったとき、フォーマットに依らず次を検査し、違反があれば `MmeError` を投げます。

- `startMs` / `endMs` が有限で 0 以上
- `endMs >= startMs`

ただし、渡された chapter がファイルから読める chapter と同じで、writer がそれを書き直さずに残す場合 (ID3v2: MP3 / WAV / AIFF。「[変更のない chapter (ID3v2)](#変更のない-chapter-id3v2)」) は、違反があっても通します。`CHAP` の時刻は 32 bit の符号なし整数なので、終了が開始より前の chapter (`endMs < startMs`) はファイルから読めます。これを弾くと、`loadTrack` の結果を `saveTrack` へ渡す手順では、そのファイルの tag をまったく編集できなくなるためです (issue #149)。

- 検証に失敗したときだけ、フォーマットの登録 (`FormatRegistration.keepsChapters`) に「この chapter を渡されたら既存の chapter を残すか」を問い合わせる。残すなら writer へ進み、残さないなら検証の `MmeError` を投げる
- 問い合わせの判定は writer が使うものと同じ (`matchesId3v2Chapters`)。通った chapter の値は書かれず、既存の `CHAP` / `CTOC` が残る
- chapter を 1 つでも変えると判定から外れ、違反する chapter は従来どおり `invalid-tag` になる。直すには、その chapter の時刻も正しい値にして渡す
- MP4 と Vorbis Comment は対象外。どちらの reader も `startMs` の昇順に並べ、`endMs` を次の chapter の開始などから決めるため、読み取りの結果が検証に違反することがない

次は検査せず、writer が吸収します。

- 並び順: 非 ID3v2 は `startMs` の昇順に並べ替えて書く。ID3v2 は渡された順に書く
- `id` の重複: 非 ID3v2 は `id` を書かないため無関係。ID3v2 は現状の挙動のまま
- 件数の超過、長すぎる title: 上限で打ち切る

## 階層の平坦化

`subChapters` を持つ一覧を書くときは、どのフォーマットでも深さ優先でたどって **葉の chapter だけ** を取り出します。親の chapter は子の範囲を覆う見出しであり、並べると時刻が重なるためです。

ID3v2 も同じです。writer は葉の chapter を `CHAP` として並べ、1 つの最上位 `CTOC` にまとめます。入れ子の `CTOC` は書きません。この `CTOC` に入るのは 255 件までで、それより後ろは打ち切ります。

読み取りで `subChapters` が設定されることはありません。入れ子の `CTOC` を持つ ID3v2 の tag は、目次の順に `CHAP` を並べた平坦な一覧として読みます。

v1.2 の writer は親と子をすべて `CHAP` として並べ、256 件以上を `invalid-tag` にしていました。`getChapterSupport` が ID3v2 で `subChapters` を挙げ、`maxCount` を返さなかった点とあわせて、issue #137 で他のフォーマットと同じ規則に揃えました。階層のない一覧の出力は v1.2 と同じバイト列です。

## 変更のない chapter (ID3v2)

`loadTrack` が返す `Track` は常に `chapters` を持つため、tag だけを変えて `saveTrack` へ渡すと chapter も渡されます。書き直すと平坦な `CTOC` になり、他のツールが書いた入れ子の `CTOC` や、reader が扱わない `CHAP` の sub-frame が失われます。

そこで MP3 / WAV / AIFF の writer は、渡された chapter を読み取りの結果と比べ、同じなら `chapters` が `undefined` のときと同じ経路を通り、`CHAP` / `CTOC` をそのまま残します。[MP4](mp4-write.md) と [Vorbis Comment](vorbis-comment.md) の「変更のない chapter」と同じ考え方です。

- 比べるのは葉の chapter を渡された順に並べたものの、`id`、開始・終了時刻 (ms 未満は切り捨て)、title、URL、画像 (MIME type、種類、説明、バイト列)。title と URL は、ないものと空文字を同じとみなす
- 残す `CHAP` は、byte offset (開始・終了) だけを `0xFFFFFFFF` (未使用) に変える。保存で tag の大きさや ID3 chunk の位置が変わると音声の位置がずれ、offset を優先する player が誤った位置へ seek するためである。時刻は変わらないので、player は時刻で seek する。`chapters` を省略した保存でも同じ扱いにする (`extras/id3v2Extras/clearChapByteOffsets.ts`)
- tag を別の version として書くときは、残す `CHAP` / `CTOC` の sub-frame を元の version で解析し、書き込む version の header で組み立て直す (`extras/id3v2Extras/convertChapSubFrames.ts`)。sub-frame の header の size は v2.3 では通常の整数、v2.4 では synchsafe で、そのまま残すと 128 バイト以上の sub-frame (長い title、chapter 画像) が読めなくなるためである。MP3 は既定で v2.3 として書くので、v2.4 の tag が該当する。sub-frame より前の部分 (element ID、時刻、子の element ID) はどちらの version でも同じなので、入れ子の `CTOC` と 256 件以上の `CHAP` はそのまま残る。`chapters` を省略した保存でも同じ扱いにする (issue #140)
- sub-frame の本体は解析後のもの (v2.4 の unsynchronisation と data length indicator を外したもの) で、flag は 0 になる。writer が残すほかの frame と同じ扱いである。最後に解析できた sub-frame より後ろのバイト (padding、解析できないデータ、synchsafe でない size を持つ v2.4 の sub-frame) は変えない
- それ以外は、sub-frame を含めてバイト列のまま書き戻す。version が変わらない保存では sub-frame にも触れない
- 判定は `extras/id3v2Extras/matchesId3v2Chapters.ts` に置く

## 対応状況の公開

```ts
// src/extras/chapter/getChapterSupport.ts
export type ChapterSupport = {
  /** Whether the format can carry chapters at all. */
  readonly supported: boolean;
  /** `ChapterInfo` fields that survive a write. */
  readonly fields: ReadonlyArray<"endMs" | "title" | "url" | "picture" | "subChapters">;
  /** Maximum number of chapters, when the format has one. */
  readonly maxCount?: number;
  /** A copy of the chapter list that holds fewer chapters than the format as a whole. */
  readonly cappedCopy?: { readonly name: string; readonly maxCount: number };
};

export const getChapterSupport = (format: AudioFormat): ChapterSupport => { ... };
```

- `wma` / `ape` は `supported: false`
- ID3v2 は `fields` に `subChapters` を含めず、`maxCount` に 255 を返す
- MP4 は 2 形式を書くため、`fields` は「どちらかの形式で残るもの」(`endMs` / `title`)、`maxCount` は設けない。Nero 側だけ 255 件で打ち切られることは `cappedCopy` (`{ name: "Nero list", maxCount: 255 }`) で伝える
- CLI はエラーと案内の判定に、GUI は対応マトリックスと入力欄の無効化に使う

## ファイル配置

```
packages/core/src/extras/chapter/
  converters/               既存 (ID3v2)。ここに Nero / QuickTime / Vorbis Comment の変換を足す
  normalizeChapters.ts
  getChapterSupport.ts
  flattenChapters.ts
  constants.ts              上限値
```

公開は `src/mme.ts` に `normalizeChapters` / `getChapterSupport` と型 `ChapterDraft` / `ChapterSupport` を加えます。CLI の時刻付きテキストが同じ解釈を使えるよう、`parseChapterTimecode` / `formatChapterTimecode` ([Vorbis Comment chapter](vorbis-comment.md)) も公開します。
