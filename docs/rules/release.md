# リリース運用

GitHub Releases の release notes は [Release Drafter](https://github.com/release-drafter/release-drafter) で自動生成する。npm への publish は手動で実行する。

## タグ

monorepo のため、**パッケージごとに prefix の異なるタグ** を使う。

| パッケージ | タグ | Release 名 | Release Drafter 設定 |
| --- | --- | --- | --- |
| `packages/core` | `v<version>` | `v<version>` | [`core.yml`](../../.github/release-drafter/core.yml) |
| `packages/cli` | `cli-v<version>` | `CLI v<version>` | [`cli.yml`](../../.github/release-drafter/cli.yml) |
| `packages/gui` | `gui-v<version>` | `GUI v<version>` | [`gui.yml`](../../.github/release-drafter/gui.yml) |

## Draft release の自動生成

`main` へ push (= PR の merge) されるたびに [`release-drafter.yml`](../../.github/workflows/release-drafter.yml) がパッケージごとの draft release を作成 / 更新する。共通設定は [`common.yml`](../../.github/release-drafter/common.yml)、パッケージ固有の設定は上表の各ファイルに置く。

- **対象 PR**: 変更ファイルのパスで判定する。
  - core: `packages/core/**`
  - cli: `packages/cli/**` と `packages/core/**`
  - gui: `packages/gui/**` と `packages/core/**`
  - cli / gui は core を取り込んで動作するため、core の変更も release notes に載せる。`docs/` や `.github/` だけを変更した PR はどの draft にも載らない。
- **分類**: PR タイトルの Conventional Commits type で Features / Bug Fixes / Documentation / Maintenance に分ける。type ラベルは改題しても古いものが残るため、分類には使わない。
- **次バージョン**: 直近の同 prefix タグを基準に、`feat` があれば minor、`!` 付き (breaking change) があれば major、それ以外は patch を提案する。提案と異なるバージョンにする場合は publish 前に draft のタグと Release 名を編集する。
- `skip-changelog` ラベルの付いた PR は release notes と次バージョンの判定から除外する。自動作成されるバージョン更新 PR にはこのラベルが付く。

## リリース手順

1. GitHub の Releases でリリースするパッケージの draft を開き、内容とタグ / Release 名を確認して publish する。
2. [`release-version-bump.yml`](../../.github/workflows/release-version-bump.yml) がタグからパッケージとバージョンを判定し、`packages/<package>/package.json` の `version` を更新する PR (`chore(<package>): bump version to <version>`) を作成する。すでに同じバージョンなら何もしない。
3. その PR を merge する。`GITHUB_TOKEN` で作成された PR では他の workflow (Test など) が起動しない点に注意する。
4. 最新の `main` から npm へ手動で publish する (core / cli)。cli は core を `workspace:^` で参照しており、**`npm publish` ではこの指定が semver に書き換わらない** ため、必ず pnpm 経由で実行する。cli が参照する core のバージョンが npm に存在するよう、両方をリリースする場合は core を先に publish する。

   ```sh
   pnpm --filter @akabeko/music-metadata-editor publish --access public
   pnpm --filter @akabeko/music-metadata-editor-cli publish --access public
   ```

5. gui はビルド成果物を Release へ手動でアップロードする。

## 前提となるリポジトリ設定

- Settings → Actions → General → Workflow permissions の **「Allow GitHub Actions to create and approve pull requests」を有効** にする。無効のままだと手順 2 の PR 作成が失敗する。
- `chore` / `pkg:core` / `pkg:cli` / `pkg:gui` / `skip-changelog` ラベルが存在すること。手順 2 の PR 作成時に付与するため、存在しないと作成が失敗する。
