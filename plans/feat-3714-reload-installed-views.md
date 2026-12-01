# feat: open pages follow installed-plugin changes (#3714, step 4)

#3714 の C（動的に読み込む）の 4。手順2でサーバーが台帳を読み直し、手順3で Claude Code に知らせるようになったが、
開いているページは起動時に読み込んだ View のままで、新しいプラグインの結果は再読み込みするまで描けなかった。

## 変更

- **一覧に中身のキー**（`server/routes/runtime-plugin-routes.ts`）：`/api/plugins/runtime/list` の各項目に
  `contentKey`（展開先フォルダの名前＝パッケージファイルの sha256、core 7.7.0）を足す。MulmoClaude の一覧には無い
  項目で、あちらは View を一度しか読まないため要らない。理由をコメントに書いた。
- **何を読み、何を消すか**（`src/utils/installedViewSync.ts`、純粋）：読み込んだ View のキー（名前・版・中身）と
  今の一覧を比べ、新しいもの・入れ直したもの・版が変わったものを読み、一覧から消えたものを落とす。
  View のファイルは `<assetBase>/@<中身のキー>/dist/...` から読む。ブラウザは読み込んだモジュールを URL ごとに
  ページの寿命まで持つので、同じ版の入れ直しでも新しいモジュールを読ませるため。キーをクエリでなくパスに置くのは、
  View が相対で読む分割ファイルにもキーが付くようにするため（レビュー1周目）。サーバーは先頭の `@<64桁の16進>` を
  キーとして読み、今読み込んでいる中身と違えば 404 にする。
- **ページの側**（`src/runtimePluginLoader.ts`、`src/main.ts`）：起動時に加え、`installed-plugins:changed` と
  接続のたび（最初の接続も。読んだ後、知らせの部屋に入るまでの変化を拾うため。CodeRabbit）に一覧を取り直して上の計画を実行する。同時には1回だけ動き、途中の変化は終わった後に1回にまとめる。
- **View の無いプラグイン**（レビュー1周目）：読む前に `dist/vue.js` を HEAD で確かめ、404 なら View が無いものとして
  前の登録を外す（MulmoClaude も同じ確かめ方をする）。それ以外の失敗では前の View を残す。
- **描かれているカードのスタイル**（レビュー1周目）：`PluginFrame` が `css` の変化を見て、shadow root の中の
  プラグインのスタイルを差し替える。
- **登録簿**（`src/plugins-registry.ts`）：`registerInstalledPlugin`（最初のものを残す）を
  `replaceInstalledPlugin`（入れ直しで置き換える）と `removeInstalledPlugin` に替えた。同梱の View は今までどおり
  置き換えも削除もされない。
- 文言：CLI、設定画面（5か国語）、ガイド（en / ja）から「ページを再読み込みして」を消した。

## テスト

- `installedViewSync.spec.ts`：初回は全部読む、変化なしは何もしない、追加・削除・入れ直し・版の変更・別パッケージ、
  キーの無いサーバーからの移行、URL がキーで変わる・符号化される。
- `pluginsRegistryInstalled.spec.ts`：置き換え、削除で描画側の computed が消える、同梱は消えない。
- `runtimePluginModule.spec.ts`：`contentKey` を受け取り、文字列でなければその項目を捨てる。
- `runtime-plugin-routes.spec.ts`：一覧に `contentKey`（64桁の16進）が出る。
- `runtimePluginAssetRequest.spec.ts`：先頭の `@<キー>` を読む。形の違うものは普通のパスとして扱う。
- `runtime-plugin-routes.spec.ts`：キー付きの URL で配信（HEAD も）、違うキーは 404。
- `PluginFrame.spec.ts`：`css` が変わるとスタイルが差し替わり、無くなれば消える。
- `runtimePluginLoader.spec.ts`：View の無いパッケージに替わると前の View を外す。確かめが別の理由で失敗したら残す。
- 壊して確かめた（どれも赤）：キーが中身を見ない、消さない、URL を変えない、HEAD で確かめない、スタイルを差し替えない、
  サーバーがキーを確かめない。
- 実機（試験用サーバー + Playwright）：ページとセルを開いたまま `plugin add ./weather.tgz` → ページが一覧を取り直し、
  `@<sha256>/dist/vue.js` と、そこから相対で読む `@<sha256>/dist/samples-<hash>.js` を読み、`fetchWeather` の結果が
  Canvas に描かれた。コンソールのエラーは無し。

## 確かめていないこと

- 読み込み側（`runtimePluginLoader.ts`）は import の手前で決まる場合だけテストした（動的 import はテストで差し替えられない）。
  import する道は実機で確かめた。
- 外したときに開いているページから View が消えること、同じ版の入れ直しで新しい View に替わることは、実機では
  確かめていない（純粋な規則と登録簿のテストで押さえた）。
