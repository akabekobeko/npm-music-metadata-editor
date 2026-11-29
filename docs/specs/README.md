# 仕様書

`music-metadata-editor` の仕様書です。機能追加をバージョン単位でまとめます。

- [v1.3](v1.3/README.md) — chapter 対応の拡大 (MP4 / Vorbis Comment、CLI、GUI)

## 位置づけ

- バージョンは core / CLI / GUI で共通です。core の機能追加にあわせて CLI と GUI も同じバージョンで更新する前提で、1 つの仕様書に 3 パッケージぶんを書きます
- v1.2 までの設計と実装計画は [`../pkg/`](../pkg/) (パッケージ別の `architecture.md` と `plan/`) にあります。v1.3 以降の機能追加は本ディレクトリーに書き、`pkg/<package>/architecture.md` は実装の完了時に現状へ合わせて更新します
- `/security-review` の結果は従来どおり `pkg/<package>/security-review/` に置きます

## 構成

各バージョンのディレクトリーは次の構成です。

| パス | 内容 |
| --- | --- |
| `README.md` | テーマと仕様書の目次 |
| `scope.md` | やること・やらないこと、決定事項 |
| `roadmap.md` | 実装フェーズの分割と順序 |
| `research/` | 調査結果 (現状、フォーマットの仕様、参考実装) |
| `architecture/` | core の設計 (データ モデル、読み書きの方式) |
| `features/` | CLI / GUI の機能仕様 |

1 ファイルは 1 トピックに絞り、長くなる場合は項目ごとに分割して分割元からリンクします。
