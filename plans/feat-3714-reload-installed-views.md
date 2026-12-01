# feat: open pages follow installed-plugin changes (#3714, step 4)

#3714 の C（動的に読み込む）の 4。手順2でサーバーが台帳を読み直し、手順3で Claude Code に知らせるようになったが、
開いているページは起動時に読み込んだ View のままで、新しいプラグインの結果は再読み込みするまで描けなかった。

## 変更

- **一覧に中身のキー**（`server/routes/runtime-plugin-routes.ts`）：`/api/plugins/runtime/list` の各項目に
  `contentKey`（展開先フォルダの名前＝パッケージファイルの sha256、core 7.7.0）を足す。MulmoClaude の一覧には無い
  項目で、あちらは View を一度しか読まないため要らない。理由をコメントに書いた。
- **何を読み、何を消すか**（`src/utils/installedViewSync.ts`、純粋）：読み込んだ View のキー（名前・版・中身）と
  今の一覧を比べ、新しいもの・入れ直したもの・版が変わったものを読み、一覧から消えたものを落とす。
  View の URL には `?k=<中身のキー>` を付ける。ブラウザは読み込んだモジュールを URL ごとにページの寿命まで持つので、
  同じ版の入れ直しでも新しいモジュールを読ませるため。
- **ページの側**（`src/runtimePluginLoader.ts`、`src/main.ts`）：起動時に加え、`installed-plugins:changed` と
  再接続で一覧を取り直して上の計画を実行する。同時には1回だけ動き、途中の変化は終わった後に1回にまとめる。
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
- 壊して確かめた（どれも赤）：キーが中身を見ない、消さない、URL を変えない。
- 実機（試験用サーバー + Playwright）：ページとセルを開いたまま `plugin add ./weather.tgz` → ページが一覧を取り直し、
  `dist/vue.js?k=<sha256>` を読み、`fetchWeather` の結果が Canvas に描かれた。コンソールのエラーは無し。

## 確かめていないこと

- 読み込み側（`runtimePluginLoader.ts`）の配線はテストが無い（動的 import をテストで差し替えられないため）。実機で確かめた。
- 外したときに開いているページから View が消えること、同じ版の入れ直しで新しい View に替わることは、実機では
  確かめていない（純粋な規則と登録簿のテストで押さえた）。
- View のモジュールが相対で読む分割ファイル（例 `samples-<hash>.js`）には `?k=` が付かない。Vite の出力は
  中身でファイル名が変わるので、入れ直しで中身が変われば別の URL になる。
- すでに描かれているカードは、View が置き換わると新しい View で描き直されるが、スタイル（`css`）は枠が作られたときの
  ままになり得る。
