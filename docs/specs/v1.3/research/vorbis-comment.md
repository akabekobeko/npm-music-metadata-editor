# Vorbis Comment の chapter

FLAC / Ogg Vorbis / Opus の chapter は、Vorbis Comment のフィールドとして入ります。Xiph の wiki にある [Chapter Extension](https://wiki.xiph.org/Chapter_Extension) が仕様です (最終更新は 2015 年)。

## フィールド

| フィールド名 | 値 |
| --- | --- |
| `CHAPTERxxx` | 開始時刻 |
| `CHAPTERxxxNAME` | chapter の名前 |
| `CHAPTERxxxURL` | chapter に関連する URL (仕様の「Further Fields」) |

- `xxx` は 000 から 999 の 3 桁の番号。仕様は「1000 件あれば十分」としている
- 仕様の例は `CHAPTER001` から始まる。000 が有効かは明記されていない
- 開始時刻の書式は「Hour:Min:DecimalSeconds」で、例は `CHAPTER002=00:05:00.000`
- 値は Vorbis Comment の規則どおり UTF-8

仕様の例です。

```
CHAPTER001=00:00:00.000
CHAPTER001NAME=Chapter 1
CHAPTER002=00:05:00.000
CHAPTER002NAME=Chapter 2
```

## 仕様に書かれていないこと

- **終了時刻**: フィールドがない。次の chapter の開始、最後は曲の長さで補う
- **順序**: 規則としては書かれていない。番号順と時刻順が一致する保証はない
- **大文字と小文字**: この仕様には記述がない。Vorbis Comment のフィールド名は大文字と小文字を区別しない規則なので、それに従う
- **対象のコンテナー**: 「Ogg の中の VorbisComment」として書かれている。FLAC と Opus も同じ Vorbis Comment を使うため、同じフィールドを使える

## 実ファイルでの揺れ

ATL.NET のテスト データ (Ogg Vorbis) を解析した結果です。

| ファイル | 内容 |
| --- | --- |
| `chapters.ogg` | `chapter001` から `chapter009`。キーは小文字。`name` と `url` を持つ |
| `chapters_0indexed.ogg` | 同じ内容で `chapter000` から `chapter008` |

- 番号は 000 始まりと 001 始まりの両方がある
- キーが小文字のファイルがある
- 時刻は `00:00:15.000`、`00:01:51.500` のように小数部 3 桁

FLAC と Opus の chapter 付きデータは ATL.NET にありません。v1.3 のテストは自前のフィクスチャーを使います。

## ATL.NET の扱い

- `CHAPTER` で始まるキーを、大文字と小文字を区別せずに chapter として扱う
- 番号は桁数を問わず読む (`CHAPTER2`、`CHAPTER02NAME`)
- 書き込みは 3 桁で、読んだ番号を保ち、新しい chapter は 000 から振る
- 時刻の書き出しは 1 時間未満だと `MM:SS.<ms>` になり、ミリ秒部分をゼロ埋めしない

時刻の書式は仕様の例 (`HH:MM:SS.mmm`) と一致しないため踏襲しません。詳細は [ATL.NET の実装](atl-net.md) を参照してください。

## 未確認の点

FFmpeg が書き出す番号の開始 (000 か 001 か) は、ソースの取得に失敗したため確認できていません。v1.3 の読み取りは両方を受け付けるため影響はありません。書き込みの番号は仕様の例にあわせます ([Vorbis Comment chapter](../architecture/vorbis-comment.md))。

## FLAC の CUESHEET

FLAC には `CUESHEET` metadata block もあります。CD の track と index の位置を sample 数で持ちますが、title を持てません。ATL.NET も未実装 (TODO コメントのみ) です。v1.3 では扱いません。

## 参考

- [Xiph wiki: Chapter Extension](https://wiki.xiph.org/Chapter_Extension)
- [ATL.NET の実装](atl-net.md)
