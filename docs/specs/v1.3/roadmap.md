# ロードマップ

v1.3 の実装フェーズ分割です。core を先に積み上げ、CLI と GUI はリリース前の core を workspace 参照で使います。詳細タスクは実装時に issue 化します。

```
Phase 1  core: モデル            正規化 / 対応状況の公開 / 既存 ID3v2 経路への適用
Phase 2  core: Vorbis Comment    FLAC / Ogg Vorbis / Opus の読み書き
Phase 3  core: MP4 読み取り      Nero / QuickTime / 優先順位
Phase 4  core: MP4 書き込み      Nero / QuickTime / offset 補正
Phase 5  CLI                     JSON の省略可能化 / テキスト入出力 / 未対応フォーマットのエラー
Phase 6  GUI                     Chapters ダイアログ / 保存経路 / 対応マトリックス
Phase 7  仕上げ                  ドキュメント / バージョン / security review
```

## Phase 1: core のモデル

**ゴール: フォーマットに依らない正規化と対応状況が core から使える。既存の ID3v2 の挙動は変わらない。**

- `normalizeChapters` と `getChapterSupport` の追加と公開 ([chapter モデル](architecture/chapter-model.md))
- 書き込み前の検証 (負の時刻、非有限値) と平坦化
- ID3v2 の読み書きは現状のまま。round-trip のテストで変化がないことを確認する

## Phase 2: core の Vorbis Comment

**ゴール: FLAC / Ogg Vorbis / Opus で `loadTrack` が chapter を返し、`saveTrack` で書き換えられる。**

- `CHAPTERxxx` / `CHAPTERxxxNAME` / `CHAPTERxxxURL` の読み取りと書き出し ([Vorbis Comment chapter](architecture/vorbis-comment.md))
- `writeFlac` / `writeOgg` で、chapter 指定時に既存の chapter キーを取り除く
- フィクスチャー生成スクリプト (`fixtures:flac` / `fixtures:ogg`) への chapter 付き variant の追加

## Phase 3: core の MP4 読み取り

**ゴール: Nero のみ、QuickTime のみ、両方を持つファイルから chapter が読める。**

- `chpl` の解析 (version 0 / 1)
- `tref` / `chap` から text track をたどり、`stts` / `stsc` / `stsz` / `stco` / `co64` から sample を読む
- 優先順位と `Warning` ([MP4 chapter の読み取り](architecture/mp4-read.md))。chapter 画像の track の検出を含む
- フィクスチャー生成スクリプト (`fixtures:mp4`) への variant の追加。ffmpeg など外部ツールが書いたファイルでの確認方法もこのフェーズで決める

## Phase 4: core の MP4 書き込み

**ゴール: chapter の追加・差し替え・削除ができ、書いたファイルを ffprobe と再生アプリが読める。**

- `chpl` の生成と `udta` への組み込み
- chapter text track の生成、`tref` / `chap` の追加、`mvhd` の `next_track_ID` 更新
- 最初の `mdat` の先頭への sample の挿入と、複数箇所の変更に対応した offset 補正 ([MP4 chapter の書き込み](architecture/mp4-write.md))
- 既存 chapter の取り除きと、sample が連続していないファイルの拒否
- `overwriteChapterPictures` による chapter 画像の保護

Nero と QuickTime は別々の PR にできます。Nero は `udta` の再構築だけで済むため先に入れます。

## Phase 5: CLI

**ゴール: 新しいフォーマットで `mme chapter` が動き、テキストで入出力できる。**

- `validateChapters` の緩和と core の `normalizeChapters` の利用
- `list --text` / `set --text` ([CLI の chapter コマンド](features/cli-chapter.md))
- 未対応フォーマットへの `set` のエラー、落ちるフィールドの案内
- `--overwrite-pictures` と、指定がないときの拒否
- README とヘルプ文言の更新

## Phase 6: GUI

**ゴール: Chapters ダイアログで編集し、保存できる。**

- 編集 store の `commitChapters`、`isTrackDirty` への chapter の追加
- Chapters ダイアログと下書きの変換 ([GUI の Chapters ダイアログ](features/gui-chapters-dialog.md))
- 対応マトリックスを core の `getChapterSupport` から組み立てる
- `saveDirtyRows` で chapter を変更した行だけ `chapters` を送る
- chapter 画像を上書きするチェックボックスと、保存要求への `overwriteChapterPictures` の受け渡し
- en / ja の文言

## Phase 7: 仕上げ

**ゴール: 配布できる。**

- `docs/field-mapping.md` / `.ja.md`、各パッケージの README と `architecture.md` の更新
- core / CLI / GUI の `version` を 1.3.0 にする
- `/security-review` を実行し、`docs/pkg/<package>/security-review/v1.3.0.md` に記録する。MP4 の sample 解析は外部入力の offset と長さを扱うため、重点的に見る

## フェーズ間の依存関係

- Phase 2 / 3 は Phase 1 に依存し、互いには独立です
- Phase 4 は Phase 3 の解析結果 (既存 chapter の位置) を使います
- Phase 5 / 6 は Phase 1 があれば着手でき、フォーマットの対応は core の進行にあわせて自動的に広がります
- Phase 6 の「chapter を変更した行だけ送る」変更は、Phase 4 より前に入れます。入れないまま MP4 の書き込みが有効になると、tag だけを編集した保存でも chapter が書き直されます ([現状](research/current-state.md))。Phase 4 では core 側にも、ファイルと同じ chapter は書き直さない判定を入れました ([MP4 chapter の書き込み](architecture/mp4-write.md))
