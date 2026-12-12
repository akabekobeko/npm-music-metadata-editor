# v1.3

`music-metadata-editor` v1.3 の仕様書です。chapter を読み書きできるフォーマットを増やし、CLI と GUI から編集できるようにします。

## テーマ

**chapter を MP4 と Vorbis Comment でも読み書きできるようにし、GUI に編集 UI を追加する。**

- core: MP4 / M4A / M4B の chapter (Nero 形式と QuickTime 形式) を読み書きする
- core: FLAC / Ogg Vorbis / Opus の chapter (Vorbis Comment の `CHAPTERxxx`) を読み書きする
- CLI: `mme chapter` を新しいフォーマットに対応させ、時刻付きテキストでの入出力を追加する
- GUI: chapter を編集するダイアログを追加する

v1.2 の時点で chapter を読み書きできるのは ID3v2 (MP3 / WAV / AIFF) だけです。詳細は [現状](research/current-state.md) を参照してください。

## 仕様書の構成

エントリーポイントを README、調査結果を `research/`、core の設計を `architecture/`、CLI / GUI の機能仕様を `features/` に置きます。

### 計画

- [スコープ](scope.md)
  - v1.3 でやること・やらないこと、決定事項
- [ロードマップ](roadmap.md)
  - 実装フェーズの分割と順序

### 調査

- [現状](research/current-state.md)
  - v1.2 時点の core / CLI / GUI の chapter 対応と、見つかった不整合
- [MP4 の Nero chapter](research/mp4-nero.md)
  - `moov.udta.chpl` のバイナリー レイアウト
- [MP4 の QuickTime chapter](research/mp4-quicktime.md)
  - chapter 用 text track の構造と参照のたどり方
- [Vorbis Comment の chapter](research/vorbis-comment.md)
  - `CHAPTERxxx` フィールドの仕様と実ファイルでの揺れ
- [ATL.NET の実装](research/atl-net.md)
  - 参考実装の読み書き方式と、踏襲しない点

### アーキテクチャー

- [chapter モデル](architecture/chapter-model.md)
  - `ChapterInfo` とフォーマットの対応、正規化、対応状況の公開
- [MP4 chapter の読み取り](architecture/mp4-read.md)
  - Nero / QuickTime の読み取りと優先順位
- [MP4 chapter の書き込み](architecture/mp4-write.md)
  - 2 形式の書き出し、sample データの配置、offset の補正
- [Vorbis Comment chapter](architecture/vorbis-comment.md)
  - キーの解釈、時刻の書式、既存エントリーの置き換え

### 機能仕様

- [CLI の chapter コマンド](features/cli-chapter.md)
  - JSON の省略可能フィールド、テキスト形式、未対応フォーマットの扱い
- [GUI の Chapters ダイアログ](features/gui-chapters-dialog.md)
  - 一覧と編集、検証、保存の経路

### QA

- [QA 記録](qa.md)
  - リリース前に実ファイルで行った確認、見つかった問題、未実施の確認

## リリース

v1.3 はマイナー リリースです。core / CLI / GUI の `version` を 1.3.0 に揃えます。Pull Request のタイトルと scope は [Git 運用](../../rules/git.md) に従います。
