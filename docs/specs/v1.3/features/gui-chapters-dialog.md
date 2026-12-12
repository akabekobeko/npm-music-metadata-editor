# GUI の Chapters ダイアログ

chapter を編集するダイアログと、保存までの経路の仕様です。構成は既存の Pictures / Lyrics ダイアログ (`docs/pkg/gui/plan/phase-05-extras.md`) にならいます。現状は [現状](../research/current-state.md) を参照してください。

## 開き方

- スプレッドシートの `chapters` セルをダブル クリックで開く (Pictures / Lyrics と同じ)
- フォーマットが chapter を持てない場合 (`supportsChapters: false`) は開かず、Toast で案内する。文言のキーは `format.unsupported.chapters`
- `chapters` 列を `NEVER_EDITABLE_COLUMNS` から外し、`isCellWritable` は `entry.supportsChapters` を返す。未対応フォーマットのセルは無効の見た目になる。見た目だけを無効にし (`aria-disabled`)、操作は受け取って上記の Toast を出す
- セルのボタンにフォーカスがあるときは、Enter / Space でも開く
- セルの表示は件数のまま (0 件は空)

## レイアウト

```
┌──────────────────────────────────────────────────────────────────────┐
│ Chapters — audiobook.m4b                                             │
├──────────────────────────────────────────────────────────────────────┤
│ [+ Add] [Import…] [Export…]                              3 chapters  │
│ ┌────┬──────────────┬──────────────────────────┬──────────────────┐  │
│ │ #  │ Start        │ Title                    │ URL              │  │
│ ├────┼──────────────┼──────────────────────────┼──────────────────┤  │
│ │ 1  │ 00:00:00.000 │ Intro                    │ (無効)        [×]│  │
│ │ 2  │ 00:00:15.000 │ Creating a new production│ (無効)        [×]│  │
│ │ 3  │ 00:01:51.500 │ Get a free account!      │ (無効)        [×]│  │
│ └────┴──────────────┴──────────────────────────┴──────────────────┘  │
│ ⚠ M4A の Nero 形式は 255 件までです                                  │
│ [ ] 既存の chapter 画像を削除して上書きする                          │
├──────────────────────────────────────────────────────────────────────┤
│                                               [Cancel]   [Apply]     │
└──────────────────────────────────────────────────────────────────────┘
```

- 行は `Start` の昇順で表示する。時刻を編集して確定すると並び直す
- `#` は表示上の連番で、`id` ではない
- 終了時刻の列は置かない。次の chapter の開始から決まるため、入力させない
- `URL` 列は、フォーマットが `url` を持てるとき (ID3v2、Vorbis Comment) だけ入力できる。持てないフォーマットでは列ごと無効にする
- 行数が多い場合は一覧をスクロールさせる。Virtualization は入れない (上限は下記)
- チェックボックスは、track が chapter 画像を持つときだけ表示する (下記「既存の chapter 画像の上書き」)

## 操作

| 操作 | 動作 |
| --- | --- |
| Add | 末尾に行を足す。開始時刻は最後の chapter の開始 + 1 秒 (0 件なら 0)、title は空 |
| 行の × | その行を削除する |
| Start の編集 | テキスト入力。確定時に解釈し、`HH:MM:SS.mmm` に整形して並び直す |
| Title / URL の編集 | テキスト入力 |
| Import | 時刻付きテキストのファイルを選び、**一覧を置き換える** |
| Export | 現在の一覧を時刻付きテキストで保存する |
| Apply | 検証し、問題がなければ編集 store に反映して閉じる |
| Cancel / Esc | 破棄して閉じる |

- 時刻の入力は、歌詞の `parseTimeInput` を拡張して `H:MM:SS(.mmm)` も受け付ける。`MM:SS(.mmm)` と秒だけの入力は従来どおり
  - コロンが 2 つある入力は、最後の部分が 3 桁なら従来の `MM:SS:mmm` (ミリ秒)、1〜2 桁なら `H:MM:SS` として読む。`H:MM:SS` の分と秒は 59 まで
  - Start は欄からフォーカスが外れたときに解釈する。解釈できない場合は、その場で行を強調する
- Import は一覧を置き換えるが、読み込んだ chapter の開始時刻が現在の行と一致する場合は、その行の `sourceId` と `url` を引き継ぐ。時刻付きテキストは `id` / URL / 画像を持たないため、Export して title を直し Import し直す使い方で、これらを失わないようにする
- Export は開始時刻と title だけを書く。開始時刻を解釈できない行がある間と、0 件のときは書き出さず Toast で案内する。既定のファイル名は `<音源の名前>.chapters.txt`
- Import / Export のテキストは CLI と同じ形式 ([CLI の chapter コマンド](cli-chapter.md))。解析と整形は Renderer 側の純関数として持ち、CLI とは仕様を揃える (コードの共有は core への公開を増やすことになるため、行わない)
- ファイルの読み書きは、歌詞の LRC と同じ補助ファイル用の IPC を使う
- 再生しながら現在位置を取り込む機能はない ([スコープ](../scope.md))

## 検証

Apply のときに検証し、違反する行を強調して Apply を止めます。

| 規則 | 表示 |
| --- | --- |
| Start が解釈できない | 行の Start を強調 |
| Start が同じ行が複数ある | 該当する行を強調 |
| Start が曲の長さ以上 (`durationMs` が分かる場合) | 行の Start を強調 |
| 件数が 1,000 を超える | 一覧の下に表示 |

次は検証で止めず、一覧の下に注意として表示します。

- フォーマットの上限を超える (ID3v2 は 255 件、MP4 の Nero 側は 255 件、Vorbis Comment は 999 件)
- MP4 で先頭の chapter が 0 秒でない (QuickTime 形式では 0 秒始まりになる)
- 階層つきの chapter を平坦な一覧に置き換える (下記「階層つきの chapter」)

注意の判定は純関数 `describeChapterNotes` に置き、対応マトリックスの値だけで決めます。曲の長さの検証は、`durationMs` が 0 より大きいときだけ行います。

## 既存の chapter 画像の上書き

MP4 のファイルが chapter 画像の track を持つ場合、chapter を書き換えると画像が失われます ([MP4 chapter の書き込み](../architecture/mp4-write.md))。上書きするかどうかを、ダイアログのチェックボックスで選びます。

- **表示の条件**: track の `warnings` に、chapter 画像の track を示す `Warning` があるとき。ないときはチェックボックスを出さない
- **既定**: オフ
- **オフのとき**: 一覧は編集できるが、Apply を無効にする。チェックボックスの横に「このファイルには chapter 画像があります。上書きすると画像は削除されます」と表示する
- **オンのとき**: Apply を有効にする。適用すると、その行に「chapter 画像の上書きを許可した」ことを記録する
- Cancel で閉じればチェックの状態は破棄する。次に開いたときは、記録済みの行ならオン、そうでなければオフで始める

記録は編集 store の行ごとの状態として持ち、保存要求に `overwriteChapterPictures: true` として載せます。`revertRow` で chapter を origin に戻すと、記録も消します。

保存後に track を読み直すと、画像の track がなくなり `Warning` も消えるため、以後チェックボックスは表示されません。

## 下書きと変換

```ts
// src/renderer/features/chapters/types.ts
export type ChapterDraftRow = {
  /** Stable key for React; not the chapter `id`. */
  readonly key: string;
  /** `id` of the chapter this row was loaded from, when any. */
  readonly sourceId?: string;
  /** Raw text of the start-time cell. */
  readonly start: string;
  readonly title: string;
  readonly url: string;
};

// chaptersToDraft.ts / buildChaptersFromDraft.ts
export const chaptersToDraft: (chapters: readonly ChapterInfo[]) => ChapterDraftRow[];
export const buildChaptersFromDraft: (args: {
  readonly rows: readonly ChapterDraftRow[];
  readonly origin: readonly ChapterInfo[];
  readonly durationMs?: number;
}) => ChapterInfo[];
```

- `buildChaptersFromDraft` は core の `normalizeChapters` と同じ規則で `endMs` と `id` を補う。Renderer は core を直接 import しないため、同じ規則の純関数を Renderer に置く (Apply のたびに IPC を往復させない)。規則がずれないよう、テストで core の `normalizeChapters` / `parseChapterTimecode` / `formatChapterTimecode` の結果と突き合わせる
- `sourceId` のある行は、元の chapter の `id` と `picture` を引き継ぐ。ダイアログに画像の編集はないが、ID3v2 の chapter 画像を失わないため
- 新しい行の `id` は `chp<n>` で、一覧の行が使っている `id` を避けて振る
- 開始時刻を変えていない行は、元の `endMs` を保つ。変えた行と、その前後の行は補完し直す。前後の行が削除・追加された場合も「前後が変わった」とみなして補完し直す
- 何も変えずに Apply した場合は、組み立て直さずに元の一覧をそのまま適用し、行は dirty にならない (階層つきの場合を除く)。ファイルが開始時刻順でない一覧を持っていても、編集しない限り並べ替えない

## 階層つきの chapter

階層 (`subChapters`) を持つ track では、葉の chapter を平坦に並べて表示します。一覧の下に「適用すると階層が失われます」と表示し、Apply で平坦な一覧に置き換えます ([スコープ](../scope.md) の決定事項)。

ダイアログを開いて何も変えずに Cancel すれば、階層は保たれます。

core は読み取りで `subChapters` を設定しないため (入れ子の `CTOC` も平坦な一覧として読む)、ファイルから読んだ track でこの表示が出ることはありません。入れ子の `CTOC` を持つファイルは、chapter を変えずに保存すればそのまま残り、Apply で chapter を変えると平坦な `CTOC` に置き換わります ([chapter モデル](../architecture/chapter-model.md))。

## 編集 store と保存

| 箇所 | 変更 |
| --- | --- |
| 編集 store | `commitChapters` アクションを追加 (`commitPictures` / `commitLyrics` と同じ形)。chapter 画像の上書きの許可を一緒に受け取り、行ごとに保持する |
| `isTrackDirty` | chapter を比較に加える。`id` / `startMs` / `endMs` / `title` / `url` と、`picture` のバイト列、`subChapters` を再帰的に比べる |
| `revertRow` | chapter も origin へ戻す |
| `saveDirtyRows` | **chapter が origin と異なる行だけ** `chapters` を保存要求に含める。上書きを許可した行は `overwriteChapterPictures: true` も含める |
| IPC (`mme:track:save`) | 要求に `overwriteChapterPictures?: boolean` を追加し、Main の `onSaveTrack` が `saveTrack` へ渡す |
| `useDialogState` | `openChapters` / `applyChapters` と `ActiveDialog` の `kind: "chapters"` を追加 |

`saveDirtyRows` の変更が要点です。v1.2 は常に `chapters` を送るため、MP4 の書き込みが有効になると、title だけを編集した保存でも chapter が書き直されます。chapter 画像を持つファイルでは core が保存を拒否するため、tag の編集まで保存できなくなります。`chapters` を省略すれば core は既存の chapter に触れません。

チェックボックスを通さずに拒否の `MmeError` が返った場合 (読み込み後にファイルが外部で変更されたなど) は、他の保存エラーと同じく行ごとのエラーとして表示します。

この変更は core の MP4 書き込みより先に入れます ([ロードマップ](../roadmap.md))。

## 対応マトリックス

Main の `buildFormatSupportMatrix` は chapter の可否を手書きの表で持ち、`mp4` / `m4a` が実装より先に `true` になっていました。v1.3 では core の `getChapterSupport` から組み立てます。

```ts
// FormatSupportEntry に追加
/** Chapter fields the format keeps on write (`"url"`, `"picture"`, ...). */
readonly chapterFields: ReadonlyArray<string>;
/** Maximum chapter count, when the format has one. */
readonly maxChapters?: number;
/** A copy of the chapter list with its own, lower limit (MP4's Nero list). */
readonly chapterCappedCopy?: { readonly name: string; readonly maxCount: number };
/** Whether the first chapter is read back as starting at zero (MP4). */
readonly firstChapterStartsAtZero: boolean;
```

- `supportsChapters` は `getChapterSupport(format).supported`
- Renderer は `chapterFields` に `url` があるかで URL 列の有効・無効を決める
- `chapterCappedCopy` は `getChapterSupport(format).cappedCopy` をそのまま渡し、Nero 側の 255 件の注意に使う
- `firstChapterStartsAtZero` は core が持たない情報のため、Main に `mp4` / `m4a` の一覧として置く。先頭が 0 秒でないときの注意に使う
- snapshot テスト (`buildFormatSupportMatrix.test.ts`) を更新する

## ファイル配置

```
packages/gui/src/renderer/
  components/app/ChaptersDialog/
    ChaptersDialog.tsx
    ChapterTable.tsx
    ChapterTextImportButton.tsx
    ChapterTextExportButton.tsx
    useChaptersDialog.ts
  features/chapters/
    types.ts
    constants.ts               行数の上限、chapter 画像の Warning のコード
    chaptersToDraft.ts
    buildChaptersFromDraft.ts
    flattenChapters.ts         葉の chapter の取り出し、階層の有無
    formatChapterTime.ts       `HH:MM:SS.mmm` への整形
    parseChaptersText.ts
    formatChaptersText.ts
    importChapterRows.ts       Import 後の行の組み立て
    validateChapterDraft.ts
    describeChapterNotes.ts    一覧の下に出す注意の判定
  features/edit/
    setChapters.ts
  components/app/Spreadsheet/SpreadsheetBody/cells/
    ChaptersSummaryCell.tsx
```

chapter 画像の `Warning` のコード (`mp4-chapter-pictures`) は Renderer の `constants.ts` に写しを置き、core の `MP4_CHAPTER_PICTURES_WARNING_CODE` と一致することをテストで確かめます。

## テスト

- 純関数: `chaptersToDraft` / `buildChaptersFromDraft` (`id` と `picture` の引き継ぎ、`endMs` の補完)、`validateChapterDraft`、テキストの解析と整形
- `isTrackDirty`: chapter の各フィールドの差、階層の差
- `saveDirtyRows`: chapter を変えていない行で `chapters` が送られないこと、上書きを許可した行だけ `overwriteChapterPictures` が送られること
- ダイアログ: 追加、削除、並び直し、URL 列の無効化、検証エラーで Apply が止まること、chapter 画像のある track でチェックを入れるまで Apply が無効であること
- 手動: MP4 / FLAC / MP3 のそれぞれで編集して保存し、読み直した内容が一致すること
