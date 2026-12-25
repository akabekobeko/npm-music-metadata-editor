# core 設計概要

`@akabeko/music-metadata-editor` (以下 core) は、音楽ファイルのメタデータを **読み書き** する Node.js + TypeScript 製ライブラリーです。本ドキュメントは新規メンバーが core の構造をひとまず把握するための入門資料です。詳細はソース・テスト・ [`plan/README.md`](plan/README.md) を参照してください。

> 計画索引: [`plan/README.md`](plan/README.md) ／ `/security-review` 結果: [`security-review/`](security-review/) ／ ルール: [`../../rules/README.md`](../../rules/README.md)

## 1. 役割

- 音楽ファイル (MP3 / FLAC / MP4 / OGG / APE / WAV / AIFF / WMA) のメタデータを **共通の `Track` モデル** で扱えるようにする。
- 読み書きの **処理フロー** (バイナリ → 内部モデル → バイナリ) を提供し、CLI や GUI など上位層はそこに乗るだけにする。
- 参考実装は [ATL.NET (Zeugma440/atldotnet)](https://github.com/Zeugma440/atldotnet) ですが、コードはそのまま移植せず Node.js + TypeScript として再設計しています。

非ゴール:

- オーディオ デコード / 再生
- ファイル形式の変換 (フォーマット間トランスコード)
- 巨大ファイルのストリーミング書き込み (現状は in-memory リビルドが基本)

## 2. レイヤー構成

```mermaid
flowchart TB
    user["利用者 (CLI / GUI / アプリ)"]
    subgraph public["公開 API (src/api/)"]
        track["loadTrack / saveTrack"]
        meta["readMetadata / writeMetadata"]
    end
    registry["フォーマット レジストリー (src/formats/registry.ts)<br/>detect + FormatHandler テーブル"]
    formats["フォーマット別 reader / writer (src/formats/)<br/>mp3 / flac / mp4 / ogg / ape / wav / aiff / wma"]
    tags["タグ実装 (src/tags/)<br/>id3v1 / id3v2 / vorbisComment / ape"]
    extras["拡張メタデータ (src/extras/)<br/>picture / chapter / lyrics"]
    io["I/O (src/io/)<br/>bufferCursor / bufferWriter / file"]
    types["共通型 (src/types.ts)"]
    errors["MmeError (src/errors/)"]

    user --> public
    track --> meta
    meta --> registry
    registry --> formats
    formats --> tags
    formats --> extras
    formats --> io
    tags --> io
    extras --> io
    public --> errors
    formats --> errors
    public --> types
    formats --> types
    extras --> types
```

役割を 1 行で:

- **`src/api/`**: 公開 API の本体。フォーマットに依存しないオーケストレーション。
- **`src/formats/`**: コンテナごとの reader / writer。`registry.ts` に自分を登録する自己完結モジュール。
- **`src/tags/`**: タグ形式 (ID3v1/v2、Vorbis Comment、APE Tag) のパーサー / ビルダー。複数の format から共有される。
- **`src/extras/`**: 画像・章・歌詞のフォーマット非依存モデルと、各タグ形式 ↔ モデルの相互変換アダプタ。
- **`src/io/`**: バッファ・ファイルの低レベル I/O ヘルパー。
- **`src/utils/`**: 文字エンコーディング、syncsafe int などの汎用ユーティリティ。
- **`src/errors/mmeError.ts`**: 単一の `MmeError` 階層 (`MmeErrorCode` で分類)。
- **`src/types.ts`**: 公開型の単一ファイル。`Track` / `TagData` / `PictureInfo` / `ChapterInfo` / `LyricsInfo` などすべてここに集約。

## 3. 公開 API

`src/mme.ts` がライブラリーのエントリ ポイントです。`import` された時点ですべての format ハンドラを `registry` に登録するため、利用側は format を意識せずに 4 つの API を呼べます。

```mermaid
flowchart LR
    classDef high fill:#fff5d6,stroke:#caa64b,color:#5d4a17;
    classDef low fill:#e8f1ff,stroke:#4d7fbf,color:#143a6b;

    in1["File / Bytes"]:::low
    out1["Track"]:::high
    in2["Track + Source"]:::high
    out2["File / Bytes"]:::low
    in3["File / Bytes"]:::low
    out3["MetadataReadResult"]:::low
    in4["File / Bytes"]:::low
    out4["File / Bytes"]:::low

    in1 --> loadTrack["loadTrack (高レベル)"]:::high --> out1
    in2 --> saveTrack["saveTrack (高レベル)"]:::high --> out2
    in3 --> readMetadata["readMetadata (低レベル)"]:::low --> out3
    in4 --> writeMetadata["writeMetadata (低レベル)"]:::low --> out4

    loadTrack -.-> readMetadata
    saveTrack -.-> writeMetadata
```

| API | 想定ユース | 入力 | 出力 |
| --- | --- | --- | --- |
| `loadTrack(input, options?)` | アプリ内で **不変モデル** として扱いたい | パス or `Uint8Array` | `Track` (`additionalFields` / `warnings` が常に存在) |
| `saveTrack(track, options)` | 編集後の `Track` をファイル / バイト列に書き戻す | `Track` + `SaveTrackOptions` | `Uint8Array` (出力先未指定 + Buffer 入力時のみ) |
| `readMetadata(input, options?)` | 低レベル: `MetadataReadResult` を直接扱う / `tagPriority` を制御したい | パス or `Uint8Array` | `MetadataReadResult` |
| `writeMetadata(source, options)` | 低レベル: `WriteOptions` で部分書き込み | パス or `Uint8Array` + `WriteOptions` | `Uint8Array` |

`loadTrack` / `saveTrack` は内部で `readMetadata` / `writeMetadata` をラップし、出力フィールドを正規化するだけです。ロジックの本体は低レベル側にあります。

### `Track` を中心とした不変モデル

```mermaid
classDiagram
    class Track {
      +AudioFormat audioFormat
      +number durationMs
      +TagData tag
      +PictureInfo[] pictures
      +ChapterInfo[] chapters
      +LyricsInfo lyrics
      +Object additionalFields
      +Warning[] warnings
    }
    class TagData {
      +string title
      +string artist
      +string album
      +number trackNumber
      +number trackTotal
    }
    class PictureInfo {
      +string mimeType
      +PictureKindValue kind
      +string description
      +Uint8Array data
    }
    class ChapterInfo {
      +string id
      +number startMs
      +number endMs
      +string title
      +ChapterInfo[] subChapters
    }
    class LyricsInfo {
      +string language
      +string unsynchronized
      +SynchronizedLyric[] synchronized
    }
    Track --> TagData
    Track --> PictureInfo
    Track --> ChapterInfo
    Track --> LyricsInfo
```

> 図中のフィールドは型のみを示しています。実際の TypeScript 定義では多くがオプショナル (`?`) で、マスターは `src/types.ts` を参照してください。

`Track` はすべて `readonly` で **編集はスプレッドで新オブジェクトを作る** スタイルです。setter は意図的に提供しません (`docs/rules/code-style.md` の方針)。

## 4. 読み込みフロー

```mermaid
sequenceDiagram
    autonumber
    participant App
    participant API as readMetadata
    participant Resolve as resolveFormat
    participant Detect as formats/detect
    participant Registry as formats/registry
    participant Reader as formats reader
    participant Tag as tags
    participant Extras as extras

    App->>API: input (path / bytes), options?
    API->>API: loadInput → bytes
    API->>Resolve: resolveFormat(bytes, options?.format)
    Resolve->>Detect: マジック バイト判定
    Detect-->>Resolve: AudioFormat
    Resolve->>Registry: getFormatHandler(fmt)
    Registry-->>Resolve: handler
    Resolve-->>API: { format, handler }
    API->>Reader: handler.read(bytes, options)
    Reader->>Tag: タグ ブロックをパース
    Tag-->>Reader: TagData fragments
    Reader->>Extras: 画像 / 章 / 歌詞を抽出
    Extras-->>Reader: PictureInfo[] / ChapterInfo[] / LyricsInfo
    Reader-->>API: MetadataReadResult
    API-->>App: result
```

### `tagPriority` (MP3 のみ)

MP3 は ID3v2 / APE / ID3v1 が同時に存在しうる唯一のコンテナーです。`ReadOptions.tagPriority` の順番で **先勝ち** マージし、未指定時のデフォルトは ATL.NET と同じ `["id3v2", "ape", "id3v1"]` です。

## 5. 書き込みフロー

```mermaid
sequenceDiagram
    autonumber
    participant App
    participant API as writeMetadata
    participant Resolve as resolveFormat
    participant Writer as formats writer
    participant Tag as tags
    participant Extras as extras

    App->>API: source (path / bytes), WriteOptions
    API->>API: source bytes を読み込み
    API->>Resolve: resolveFormat(bytes, options.format)
    Resolve-->>API: { handler }
    API->>Writer: handler.write(bytes, options)
    Writer->>Writer: 既存タグ ブロックを抽出
    Writer->>Tag: 新しい TagData をシリアライズ
    Tag-->>Writer: タグ バイト列
    Writer->>Extras: 画像 / 章 / 歌詞をシリアライズ
    Extras-->>Writer: 拡張バイト列
    Writer->>Writer: 既存音声データと結合
    Writer-->>API: 新しい bytes (Uint8Array)
    API-->>App: bytes
```

書き込みのポイント:

- **タグ部分のみ差し替え、音声フレームは無加工**。FLAC / MP4 などはパディングや atom 構造を保つように再構築します。
- `WriteOptions.tag` は `TagPatch` 型で、フィールドごとに **`undefined` = 既存値を保持 / `null` = 削除 / `""` (文字列のみ) = 削除** の 3 状態を取ります。判定は `src/utils/tagPatch/` の `hasTagValue` / `isClearedValue` に集約し、再構築型 writer (ID3v2 / ASF / RIFF INFO / AIFF native) は `applyTagPatch` で既存タグへ合成、保持型 writer (Vorbis Comment / APE / MP4 ilst) は managed key を落とすことで削除を表現します。MP4 は値を持たない atom (tombstone) を `mergeIlstAtoms` に渡して既存 atom を除去します。`(number, total)` 対を 1 エントリーに持つ形式では `fillNumberPairs` で相方を既存値から補完します。
- `WriteOptions.pictures` / `chapters` / `lyrics` は **省略時は既存値を保持**、配列を渡すと **丸ごと差し替え** という二択モデルです。
- `saveTrack` はファイルへの書き戻し / Buffer 戻り値の使い分けを担当します。出力はすべてメモリー上で組み立ててから `writeFile` で書くため、検証やパースに失敗した場合はファイルに触れません。**一時ファイル + rename による atomic な置き換えは core では行いません**。必要な呼び出し側が担当します (CLI は `writeAtomic` で行っています)。

## 6. フォーマット レジストリー

`src/formats/registry.ts` には format ID → reader / writer / detect のテーブルがあり、各 format モジュール (`formats/<fmt>/<fmt>.ts`) が自分の `register<Fmt>Format()` で登録します。`mme.ts` がライブラリーのエントリで全 format を初期化済みにすることで、利用者は import するだけで全フォーマット対応になります。

新フォーマットを追加する手順:

1. `src/formats/<fmt>/` を作成 (`detect<Fmt>.ts` / `read<Fmt>/` / `write<Fmt>/`)。
2. `register<Fmt>Format()` を export し、`registry.register(...)` を呼ぶ。
3. `src/types.ts` の `AudioFormat` ユニオンに ID を追加。
4. `src/mme.ts` で新しい `register<Fmt>Format()` を呼び出す。
5. テスト用 fixture を `packages/core/scripts/fixtures/<fmt>.ts` に追加し、`pnpm fixtures:<fmt>` で生成できる状態にする。

## 7. タグと extras の関係

タグ形式 (ID3v2 など) は **複数のフォーマットから共有** されます。たとえば ID3v2 は MP3 / WAV / AIFF が利用しますし、Vorbis Comment は FLAC / OGG が利用します。`src/tags/` 配下にコアな読み書きを置き、format 固有の取り回し (どの atom / chunk に埋めるか) は format 側で持ちます。

`src/extras/<scope>/converters/` には **タグ形式とフォーマット非依存モデル (`PictureInfo` / `ChapterInfo` / `LyricsInfo`) の相互変換** が並びます。たとえば:

- `apicToPicture` / `pictureToApic` ↔ ID3v2 APIC frame
- `flacPictureToPicture` / `pictureToFlacPicture` ↔ FLAC PICTURE block
- `chapToChapter` / `chapterToChap` ↔ ID3v2 CHAP frame
- `vorbisCommentToChapters` / `chaptersToVorbisComment` ↔ Vorbis Comment の `CHAPTERxxx`
- `usltToLyrics` / `lyricsToUslt` ↔ ID3v2 USLT frame

新しい変換ルールを追加するときは converter を 1 ファイル 1 関数で増やし、テスト (`*.test.ts`) を併置します (`docs/rules/code-style.md`)。

### chapter (v1.3)

`ChapterInfo` の型は v1.2 のままで、読み書きできるフォーマットを ID3v2 から MP4 と Vorbis Comment に広げました。設計の詳細は [`docs/specs/v1.3/`](../../specs/v1.3/README.md) をマスターとします。

| フォーマット | 保存先 | 実装 |
| --- | --- | --- |
| MP3 / WAV / AIFF | ID3v2 の `CHAP` / `CTOC` | `src/extras/chapter/converters/` (`chapToChapter` など) |
| FLAC / Ogg Vorbis / Opus | Vorbis Comment の `CHAPTERxxx` / `CHAPTERxxxNAME` / `CHAPTERxxxURL` | `src/extras/chapter/converters/` (`vorbisCommentToChapters` / `chaptersToVorbisComment`)、`src/extras/vorbisCommentExtras/isChapterKey.ts` |
| MP4 / M4A / M4B | Nero の `moov.udta.chpl` と QuickTime の chapter 用 text track | `src/extras/mp4Extras/` |
| WMA / APE | なし | — |

- **モデル**: `src/extras/chapter/` に、フォーマットに依らない `normalizeChapters` (並べ替え、`endMs` と `id` の補完) と `getChapterSupport` (フォーマットごとに残るフィールドと上限) を置き、`src/mme.ts` から公開します。CLI と GUI はこの 2 つで入力の補完と案内を行います。
- **書き込み前の検証**: `options.chapters` を受け取った writer は、時刻が有限で 0 以上、`endMs >= startMs` であることを検査し、違反は `MmeError` にします。ただし、ファイルから読める chapter と同じものが渡され、writer がそれを書き直さずに残す場合 (MP3 / WAV / AIFF) は違反を通します。終了が開始より前の `CHAP` を持つファイルでも、tag だけの編集を保存できるようにするためです (`FormatRegistration.keepsChapters`)。フォーマットが持てないフィールドと上限を超えた件数は、エラーにせず落とします。階層 (`subChapters`) は、どのフォーマットでも葉の chapter だけに平坦化します。読み取りで `subChapters` を設定することはありません。
- **ID3v2 の書き込み**: 葉の chapter を `CHAP` として渡された順に並べ、1 つの最上位 `CTOC` にまとめます (255 件まで)。ファイルと同じ chapter が渡された場合は書き直さず、他のツールが書いた入れ子の `CTOC` をそのまま残します。残す `CHAP` の byte offset は、音声の位置が変わるため未使用 (`0xFFFFFFFF`) にします (`chapters` を省略した保存でも同じ)。tag を別の version として書く場合は、残す `CHAP` / `CTOC` に埋め込まれた frame の header を、書き込む version の形式に変換します (`convertChapSubFrames`。`chapters` を省略した保存でも同じ)。
- **MP4 の読み取り**: Nero と QuickTime の両方を読み、QuickTime を優先します (Nero のほうが件数が多いときだけ Nero)。sample table (`stts` / `stsc` / `stsz` / `stco` / `co64`) のエントリー数、sample の位置と長さは外部入力として扱い、payload やファイルの大きさを超える値は chapter なしとして `Warning` を返します。例外は投げません。
- **MP4 の書き込み**: 常に 2 形式を書きます。QuickTime の sample は最初の `mdat` の先頭に挿入し、複数箇所の大きさの変化を `stco` / `co64` にまとめて補正します。ファイルと同じ chapter が渡された場合は書き直しません。
- **Vorbis Comment の書き込み**: 番号を 001 から振り直し、時刻を `HH:MM:SS.mmm` に揃えて書きます。ファイルと同じ chapter が渡された場合は書き直さず、他のツールが書いたエントリー (読み取りが捨てるものを含む) をそのまま残します。
- **chapter 画像の保護**: MP4 の chapter 画像は読みません。画像の track は、`chap` が参照する静止画 (sample entry が `jpeg` または `png `) の track です。`chap` が参照するそれ以外の track は、chapter を書き換えてもファイルと `chap` に残します。画像の track があるファイルには `Warning` (`MP4_CHAPTER_PICTURES_WARNING_CODE`) を付け、chapter の書き換えは `overwriteChapterPictures: true` がない限り `MmeError` (`chapter-pictures-present`) で拒否します。
- **既存 chapter の保持**: `options.chapters` を省略した書き込みは、どのフォーマットでも chapter に触れません。他のツールが書いた `chpl`、chapter track、`CHAPTERxxx` はそのまま残ります。

## 8. エラーと警告

- 致命的な問題は **`MmeError` (`src/errors/mmeError.ts`) を throw**。`code` (`MmeErrorCode`) で分類し、CLI 側の終了コード マップに使われます。
- **部分的な破損** は throw せず `Warning[]` (`MetadataReadResult.warnings` / `Track.warnings`) に積みます。これにより「壊れた frame は捨てつつ、残りは復元」という挙動を実現します。
- 上位層 (CLI など) は `warnings` を表示するか抑止するかをユーザーの flag で決めます。

## 9. テストとフィクスチャ

- 単体テスト: `*.test.ts` を実装ファイルにコロケーション (`docs/rules/test-strategy.md`)。
- ラウンドトリップ: `loadTrackRoundtrip.test.ts` で「読み → 書き → 読み」が安定することを確認。
- フィクスチャ生成: `packages/core/scripts/fixtures/<fmt>.ts` をスクリプトとして実行 (`pnpm fixtures:<fmt>`)。バイナリはコミットせず、必要に応じて再生成します。

## 10. 参考リンク

- 公開 API の使用例: [`packages/core/README.ja.md`](../../../packages/core/README.ja.md)
- フィールド対応表 (各タグ形式 ↔ `TagData`): [`../../field-mapping.ja.md`](../../field-mapping.ja.md)
- 開発ルール (コード スタイル / テスト / Git): [`../../rules/README.md`](../../rules/README.md)
- 実装計画 (Phase 単位): [`plan/README.md`](plan/README.md)
- 参考実装 ATL.NET: <https://github.com/Zeugma440/atldotnet>
