# deps: @mulmocast/deck 3 と beat-editor 2

## 変えるもの

| パッケージ | 前 | 後 |
| --- | --- | --- |
| `@mulmocast/deck` | ^2.1.0 | ^3.0.0 |
| `@mulmocast/beat-editor` | ^1.1.1 | ^2.0.0 |
| `@mulmocast/types` | ^2.24.0 | ^2.25.0 |
| `mulmocast` | ^2.24.0 | ^2.25.0 |

mulmocast 2.25 と types 2.25 は deck ^3 に依存する。deck ^2.1.0 のままでは deck が二重に入るので、
四つを一緒に動かし、lockfile では deck を一つにまとめる（`yarn-deduplicate`）。

## 決めたこと

- このリポのソースはこの四つを直接 import していない。使っているのは
  `@mulmoclaude/mulmoscript-plugin` で、名前を引いているのは deck の
  `slideBrandingSchema` / `slideThemeSchema` / `slideUtilityCss`、beat-editor の `beatsOf` / `withBeats`、
  types の `mulmoBeatSchema` / `mulmoScriptSchema`、mulmocast 本体と `mulmocast/browser` / `data` /
  `remotion/guide` の関数。どれも新しい版に残っていることを確かめた。
- mulmoscript-plugin 7.1.1 の peer は deck ^2.1.0 / beat-editor ^1.1.1 のままなので、install で
  peer の警告が出る。プラグイン側が deck 3 に上がった版を出したら、そちらに上げて警告を消す。
- メディアタブのスライドはプラグインが iframe の中で Tailwind（CDN）と deck の `slideUtilityCss` を読んで描くので、
  deck 3 で増えたクラス（`top-[19px]` など）はその場で効く。
- 編集タブのスライドは shadow root の中に直接描かれ、効くのはプラグインの `dist/style.css` だけ。7.1.1 のそれは
  beat-editor 1 の CSS を取り込んで作られているので、deck 3 で増えたクラスのうち `top-[19px]` が無い
  （timeline の線が丸の中心ではなく上端に出る）。テーマ色や `/40` のような色の濃さは deck の `slideUtilityCss` が
  その場で足すので効く。直すのは beat-editor 2 で作り直したプラグイン（mulmoclaude 側で 8.0.0 として出す予定）で、
  それが npm に出たらこのリポで `^8.0.0` に上げる。ホスト側で beat-editor の CSS を足す回避はしない。

## 確かめ方

- `node_modules` を消して `yarn install --frozen-lockfile` からやり直し、format:check・lint:ci・typecheck・build・test
- スクラッチの HOME で起動したサーバーで、deck 3 の timeline / columns スライドを持つ MulmoScript を
  `presentMulmoScript` で開き、iframe の中でクラスが効いていること（計算済みスタイル）とコンソールエラーが無いことを見る

## 続き: mulmoscript-plugin 8.0.0

- `@mulmoclaude/mulmoscript-plugin` を `^8.0.0` に上げた。8.0.0 の peer は deck ^3 / beat-editor ^2 /
  types・mulmocast ^2.25 なので、install の peer 警告は消える。
- 公開済みの 7.1.1 と 8.0.0 の `dist/` を比べると、JS と `.d.ts` は同一で、違うのは `style.css` だけ。
  ホストが引いている名前（`TOOL_NAME`、`STORY_SCRIPT_EXTENSIONS`、`./vue` の `plugin` / `MULMOSCRIPT_HOST_ADAPTER_KEY`、
  `./server`、`./style.css`）はそのまま使える。
- 確かめ方は上と同じ。編集タブで timeline の線（`top-[19px]`）の計算済み `top` が 19px になり、線が丸の中心を通る。
  同じ shadow root に 7.1.1 の `style.css` を差し替えると 0px に戻ることも見た。
