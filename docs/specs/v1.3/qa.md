# v1.3 の QA 記録

v1.3.0 のリリース前に、実ファイルで行った確認の記録です ([ロードマップ](roadmap.md) の Phase 7)。確認に使った実ファイルと作業用のスクリプトは、リポジトリーに含めていません。

## サマリー

- CLI: 10 個のファイル (MP3 / M4A / M4B / MP4 / ALAC / FLAC / Ogg Vorbis / Opus / WAV / AIFF) で、`set` → `list` → `clear` の往復が一致した。未対応フォーマットと `--overwrite-pictures` も仕様どおり
- GUI の保存経路 (core の同じ呼び出し): tag だけの保存で、他のツールが書いた chapter と chapter 画像がバイト単位で残った
- 見つかった問題は 2 件。どちらも音声を壊さず、issue に記録した ([見つかった問題](#見つかった問題))
- ATL.NET のテスト データ 7 個 (他のツールが書いた chapter) を読め、tag だけの保存で chapter が残った
- **GUI をアプリとして起動しての操作と、再生アプリでの目視は、この記録の時点で未実施** ([未実施の確認](#未実施の確認))

## 確認の環境

| 項目 | 内容 |
| --- | --- |
| 実施日 | 2026-12-12 |
| OS | macOS |
| 対象 | `chore/v1.3.0-release` ブランチをビルドした core / CLI |
| 音声の生成 | 60 秒の sine 波の WAV を `afconvert` で変換 (AAC の `.m4a` / `.m4b` / `.mp4`、ALAC の `.m4a`、FLAC、AIFF)。MP3 / Ogg Vorbis / Opus / WMA / APE は core のフィクスチャーを使用 |
| 既存の chapter を持つファイル | core のフィクスチャー 13 個 (Nero 形式の version 0 / 1、QuickTime 形式、`co64`、`moov` が末尾、両形式、両形式の不一致、chapter 画像つき、FLAC / Ogg Vorbis / Opus、表記の揺れた Vorbis Comment) |
| 外部の reader | AVFoundation (`AVAsset.loadChapterMetadataGroups`)、CoreAudio (`afinfo` / `afconvert`) |

## CLI

合計 184 項目のうち 180 項目が期待どおりでした。期待と違った 4 項目は [見つかった問題](#見つかった問題) の 2 件です。

| 確認 | 対象 | 結果 |
| --- | --- | --- |
| `set --json` → `list` で件数・開始時刻・title が一致 | chapter に対応する 10 ファイル | 一致 |
| `set --text` → `list` / `list --text` が一致 | 同上 | 一致 |
| `set --json -` (標準入力) | 同上 | 一致 |
| chapter を書いたあとの tag だけの書き込み (`mme write --title`) で chapter が残る | 同上 | 一致 |
| `clear` → `list` が 0 件 | 同上 | 一致 |
| デコードした PCM が書き込み前と一致 | `afconvert` でデコードできるファイル | AAC の `.m4a` / `.m4b` 以外は一致。この 2 件は問題 A |
| AVFoundation が chapter を読む (件数・開始時刻・日本語を含む title) | `.m4a` / `.m4b` / `.mp4` | 一致。`clear` 後は 0 件 |
| 未対応フォーマットへの `set` | WMA / APE | 終了コード `3`、`does not support chapters` の文言、ファイルは不変 |
| 未対応フォーマットへの `clear` | WMA / APE | 終了コード `0`、ファイルは不変 |
| chapter 画像つきの MP4 への `set` / `clear` (`--overwrite-pictures` なし) | chapter 画像つきフィクスチャー | 終了コード `1`、ファイルは不変 |
| 同じファイルへの tag だけの書き込み | 同上 | 成功。chapter と画像の warning はそのまま |
| `--overwrite-pictures` つきの `set` | 同上 | 成功。`chapter pictures removed` を表示 |
| 既存の chapter を持つファイルへの tag だけの書き込みで chapter が残る | フィクスチャー 13 個 | 表記の揺れた Vorbis Comment の 2 個以外は一致。この 2 件は問題 B |

## GUI の保存経路

GUI は、chapter を変えていない行の保存では `chapters` を core に渡しません。この呼び出し (`chapters` を省略した `writeMetadata`) を、既存の chapter を持つフィクスチャー 13 個に対してスクリプトで実行しました。**Electron を通した確認ではありません。**

62 項目すべてが期待どおりでした。

| 確認 | 結果 |
| --- | --- |
| title が書かれる | 13 個すべて |
| 読み戻した chapter と chapter 関連の warning が書き込み前と同じ | 13 個すべて |
| Vorbis Comment の `CHAPTERxxx` のエントリーがバイト単位で同じ (表記の揺れたものを含む) | FLAC / Ogg Vorbis / Opus の 5 個 |
| `chpl` atom がバイト単位で同じ、track の数が同じ | MP4 の 8 個 |
| chapter 画像つきのファイルで、chapter の書き換えは `overwriteChapterPictures` なしだと `chapter-pictures-present` で拒否される | 一致 |
| 同じファイルで、`overwriteChapterPictures: true` なら書き換えられる | 一致 |

## 他のツールが書いたファイル

ATL.NET の `ATL.unit-test/Resources/` にある chapter 付きのテスト データ 7 個を、作業用にコピーして確認しました ([ATL.NET の実装](research/atl-net.md) の「テスト データ」)。44 項目すべてが期待どおりでした。

| ファイル | 内容 | 読み取った chapter |
| --- | --- | --- |
| `MP4/chapters_NERO.mp4` | Nero 形式だけ | 4 件。0 / 1139 / 2728 / 3269 ms、title は "Chapter One" から "Chapter 四" |
| `MP4/chapters_QT.m4v` | QuickTime 形式だけ | 同じ 4 件 |
| `MP4/2tracks_QTchaps.m4a` | 両形式、音声 track の ID が 2 | 2 件 |
| `MP4/chapters_260qt255nero.m4a` | QuickTime 260 件、Nero 255 件 | 260 件。`mp4-chapter-mismatch` の warning |
| `OGG/chapters.ogg` | Vorbis Comment、001 始まり | 9 件。URL つき |
| `OGG/chapters_0indexed.ogg` | Vorbis Comment、000 始まり | 9 件。`id` は `000` から `008` |
| `MP3/chapters.mp3` | ID3v2 の `CHAP` | 9 件。URL つき |

| 確認 | 結果 |
| --- | --- |
| chapter を読める | 7 個すべて。件数・開始時刻・title は ATL.NET のテストの期待値と一致 |
| `chapters` を渡さない保存 (GUI の経路) で、title が書かれ、読み戻した chapter が同じ | 7 個すべて |
| 同じ保存で、Vorbis Comment の `CHAPTERxxx` のエントリーがバイト単位で同じ | Ogg の 2 個 |
| 読んだ chapter をそのまま渡す保存 (CLI の経路) で、開始時刻・title・URL が同じ | 7 個すべて。Ogg の 2 個はエントリーの表記が変わる (問題 B) |
| chapter の差し替え → 読み戻し、全削除 → 0 件 | 7 個すべて |
| CLI の `set --text` で差し替えた MP4 を AVFoundation が読む | MP4 の 4 個。件数・開始時刻・title が一致、`isPlayable` は `true` |

## 見つかった問題

### 問題 A: AAC の M4A / M4B に chapter を書くと、CoreAudio が末尾の padding をデコードする (issue #131)

`afconvert` が書いた AAC の `.m4a` / `.m4b` に chapter を書くと、CoreAudio が `iTunSMPB` の remainder を使わなくなり、末尾の encoder padding (976 sample、約 22 ms) をデコードします。

- 先頭から元の長さまでの PCM は完全に一致する。音声データは壊れていない
- `iTunSMPB` は残っている。chapter を `clear` すると元に戻る
- tag だけの書き込みでは起きない
- `-f mp4f` で作った `.mp4` と ALAC では起きない

**原因**: `udta` の中で、`chpl` を `meta` より前に置いていたことでした。CoreAudio は、`udta` の中で `meta` より前にほかの atom があると `meta` を読まず、`iTunSMPB` を使いません。当初は text sample を `mdat` の先頭に置くことが原因と見ていましたが、sample を `mdat` の末尾や別の `mdat` に移しても変わらず、`chpl` と `meta` の順序を入れ替えるだけで解消しました。

**対応**: `chpl` を `udta` の末尾 (`meta` の後ろ) に置き、`meta` は元の位置で置き換えるようにしました ([MP4 への書き込み](architecture/mp4-write.md) の「`udta` の子の順序」)。`afconvert` で作った AAC の `.m4a` / `.m4b` で、次のことを `afinfo` で確認しています。

- chapter の書き込み、続けての tag の書き込み、chapter の書き直し、全削除のどの後でも、valid frames が 2,646,000、remainder が 976 のまま
- chapter を書いたファイルをデコードした PCM が、書き込み前とバイト単位で同じ
- `chpl` が `meta` より前にあるファイルは、chapter を書き換えると解消する。tag だけの書き込みと、同じ chapter を渡す書き込みは `udta` の順序を変えないので、解消しない

### 問題 B: CLI の tag だけの書き込みで、Vorbis Comment の chapter のエントリーが書き直される (issue #132)

FLAC / Ogg Vorbis / Opus で、CLI の `mme write` などは読んだ `Track` をそのまま保存するため、`chapters` も core に渡ります。Vorbis Comment の writer は渡された chapter を 001 から振り直して書くので、tag だけを変える保存でも次のことが起きます。

- 読み取れる chapter の時刻・title・URL は変わらない。番号と時刻の表記が正規化される
- 開始時刻のない番号や、時刻を解釈できない番号のエントリーは消える
- 表記の揺れていないファイルでも、key が大文字になり、000 始まりの番号は 001 始まりになる (ATL.NET のテスト データで確認。`chapter000=` が `CHAPTER001=` になる)

番号の振り直しそのものは仕様どおりです ([スコープ](scope.md) の決定事項)。ただし「tag だけを編集した保存で、他のツールが書いた chapter がそのまま残る」は、CLI の経路では満たしていません。MP4 には「ファイルと同じ chapter は書き直さない」判定があり、同じ問題は起きません。GUI は影響を受けません。

**対応**: core の `writeFlac` / `writeOgg` に MP4 と同じ判定を入れ、ファイルから読める chapter と同じものが渡されたときは chapter のエントリーに触れないようにしました ([Vorbis Comment chapter](architecture/vorbis-comment.md) の「変更のない chapter」)。フィクスチャーの `chapters-loose.flac` と `vorbis-chapters-loose.ogg` に `mme write --title` を実行し、chapter のエントリーが 1 文字も変わらないことを確認しています。

## security review で見つかり、修正したもの

リリース前の [security review](../../pkg/core/security-review/v1.3.0.md) で、MP4 の chapter 書き込み前の安全検査を回り込める細工ファイルが見つかったため、同じ PR で検査を直しました。chunk offset 表 (`stco` / `co64`) が track の `stbl` 以外の場所にあるファイルへの chapter の書き込みは、`unsupported-feature` で拒否します。上の CLI と GUI の確認は、この修正を入れた状態でやり直した結果です。

## 未実施の確認

次の確認は、この記録の時点で行っていません。

| 確認 | 状況 |
| --- | --- |
| GUI をアプリとして起動し、MP4 / FLAC / MP3 を編集 → 保存 → 読み直す | 未実施。保存の経路は上のスクリプトで、ダイアログの挙動は GUI のテストで確認している |
| GUI で、chapter 画像を持つ M4B をチェックなしで Apply できないこと | 未実施。GUI のテストでは確認している |
| v1.3.0 のビルドが書いた MP4 を、再生アプリ (QuickTime Player、Apple Books、VLC) で開いての目視 | 未実施。MP4 chapter の書き込みを実装した時点の確認結果は [MP4 chapter の書き込み](architecture/mp4-write.md) の「外部の reader での確認」にある。今回は AVFoundation での読み取りまで |
| 手元での ffprobe による確認 | 未実施 (確認した環境に ffprobe がない)。CI の `pnpm compat:mp4` が Pull Request ごとに実行する |

## 関連

- [スコープ](scope.md)
- [MP4 chapter の書き込み](architecture/mp4-write.md)
- [Vorbis Comment chapter](architecture/vorbis-comment.md)
- security review: [core](../../pkg/core/security-review/v1.3.0.md) / [CLI](../../pkg/cli/security-review/v1.3.0.md) / [GUI](../../pkg/gui/security-review/v1.3.0.md)
