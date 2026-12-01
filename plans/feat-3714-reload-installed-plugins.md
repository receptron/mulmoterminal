# feat: read the installed-plugin ledger again while the server runs (#3714, step 2)

#3714 の C（動的に読み込む）の 2。台帳の変化を唯一の引き金にする。CLI や設定画面での追加・削除、
`plugins.json` の手での編集、同じワークスペースを使う MulmoClaude の書き込みが、起動し直さずに反映される。

## 変更

- **作り直せる登録簿**（`server/infra/tools/plugins-registry.ts`）
  - `installedRuntimePlugins`・`plugins`・`toolDefinitions`・`toolSummaries` と、名前から処理を引く表は、
    配列や Map の参照を保ったまま中身だけを入れ替える。読む側は今の import のままで最新を見る。
    - 読む側：MCP の broker、`/api/plugin/:toolName`、ツール一覧画面、入れたプラグインの経路。
  - `reloadInstalledPlugins()` は台帳を読み直し、MulmoClaude と同じ受け入れ規則（同梱が勝つ、台帳で先が勝つ）で
    決め直す。
  - 台帳が読めないとき（保存の途中など）は、それまでの状態を保つ。起動時に読めなければ、今までどおり何も読み込まない。
- **読み込み済みの使い回し**（`runtime-plugins.ts`）
  - 展開先（core 7.7.0 から中身のハッシュで決まる）ごとに、読み込んだプラグインを覚えておく。読み直しでファクトリを
    呼び直さない。
  - 覚えておくのは、最後に読んだ台帳にあるものだけ。置き換えた版や外したものは忘れるので、何日も読み直し続けても
    溜まらない（レビュー1周目）。
- **見張り**
  - `ledgerReloadScheduler.ts`（純粋）：`plugins.json` と `.tgz` の変化だけに反応する。少し待ってまとめ、
    読み直しは1つずつ。読み直しの途中に来た変化は、終わった後にもう1回にまとめる。失敗しても止まらない。
  - `installedPluginWatcher.ts`：`plugins/` を `fs.watch` で見張り、起動時に作る。読み直しのたびに
    `installed-plugins:changed` を pubsub で知らせる。
  - 見張りは `boot-backends.ts` で始める。テストでは `MULMOTERMINAL_SKIP_INSTALLED_PLUGINS` で止まる。
- **設定画面**
  - Settings の Installed plugins は、その知らせで一覧を取り直す。
  - 入れたプラグインの経路の `loaded` は、要求ごとに今の一覧から作る（以前は起動時の写しだった）。
- **`@mulmoclaude/core` を `^7.7.0` に上げた**
  - 展開先が中身ごとに変わるので、同じ版を入れ直しても新しいモジュールが読み込まれる。
  - `runtime-plugin-routes.spec.ts` の2か所は、古い展開先を組み立てていたので、読み込んだ `cachePath` を使う形に
    直した（receptron/mulmoclaude#3710 の round 5）。
- **文言**
  - 「起動し直して」を、動いている間の振る舞いに書き換えた。対象は CLI の結果、設定画面（5か国語）、ガイド（en / ja）、
    README。
  - まだ追従しないものも明記した。すでに動いていたエージェントのツール一覧（次の段階：MCP の `list_changed`）と、
    開いていたページの View（その次：画面で View を読み直す）。

## テスト

- `ledgerReloadScheduler.spec.ts`：まとめて1回、同時に2回は動かない、途中の変化はちょうど1回追加、関係ないファイルは
  無視、失敗しても続く。
- `installedReload.spec.ts`：実際の台帳で、追加すると全部の一覧に出て呼べる、外すと消えて 404、読めない台帳では
  前の状態を保つ、読み込み済みは使い回す。
- `InstalledPluginsSection.spec.ts`：知らせで一覧を取り直す、再接続でも取り直す（切れていた間の知らせは届かないため）、読めなかった一覧の誤りは次に読めたら消える、閉じたら聞くのをやめる。
- `installedPluginWatcher.spec.ts`：見張りを始めた直後に1回読み直す（起動時の読み込みと見張り開始の間の変化を拾う）、その後の変化でも読み直して知らせる。
- 壊して確かめた。次はどれもテストが赤になる。
  - 中身を入れ替えずに作り直す
  - 設定画面の経路が写しを使う
  - 使い回さない
  - 読めない台帳で空にする
  - 知らせで取り直さない
  - 再接続で取り直さない／見張り開始時に読み直さない
- 実機（試験用サーバー）で確かめた。
  - 起動中に `plugin add ./x.tgz` すると約1秒で一覧に出る。新しいセルから呼べて、描画とボタンも動く。
  - `plugin remove` で消え、呼び出しは 404 になる。
  - 同じ版を中身だけ変えて入れ直すと、新しい定義になる（展開先が2つ）。
  - 手で `[]` を書くと消え、戻すと出る。壊れた JSON は、この修正の後は前の状態を保つ。
