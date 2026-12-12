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
| `subChapters` | 読み取りのみ (下記の注) | 不可 (平坦化) | 不可 (平坦化) | 不可 (平坦化) |
| `id` | 保持 | 生成 | 生成 | 番号から生成 |
| 件数の上限 | なし | 255 | なし | 999 |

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

次は検査せず、writer が吸収します。

- 並び順: 非 ID3v2 は `startMs` の昇順に並べ替えて書く
- `id` の重複: 非 ID3v2 は `id` を書かないため無関係。ID3v2 は現状の挙動のまま
- 件数の超過、長すぎる title: 上限で打ち切る

## 階層の平坦化

注: ID3v2 の writer は v1.2 から、親と子をすべて `CHAP` として並べて 1 つの最上位 `CTOC` にまとめます。入れ子の `CTOC` は書かないため、書いたファイルを読み直すと平坦な一覧になります。件数は子を含めて 255 件までです。`getChapterSupport` が ID3v2 で `subChapters` を挙げる点との食い違いは issue #137 で扱います。

`subChapters` を持つ一覧を非 ID3v2 へ書くときは、深さ優先でたどって **葉の chapter だけ** を取り出します。親の chapter は子の範囲を覆う見出しであり、並べると時刻が重なるためです。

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
