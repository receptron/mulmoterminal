# feat: call an app (GUI tool) from any cell when the user names it (#3741, part 1)

#3741 の 1〜3：サーバーの口とコマンド。同梱スキル（4）と画面のアプリ一覧・Canvas を開くこと（5、6）は別の PR。

## 変更

- **`POST /api/apps/call`**（`server/routes/mcp-routes.ts`）
  - 本体は `{ sessionId, toolName, arguments }`。
  - そのセッションのための GUI MCP サーバー（`buildGuiMcpServer`、グループ指定なし＝全部、`restrictedTo` はそのセッションのもの）に、
    SDK のメモリ内の転送（`InMemoryTransport`）で繋いだクライアントから `tools/call` を送る。
  - ツールの判定（翻訳ワーカー専用、`restrictedTo` の外、知らない名前）と、プラグインへの渡し方、Canvas への結果の届け方は、
    MCP の道とまったく同じ処理を通る。二重に書かない。
  - 呼べるのは、どれかのツールグループに入っているツールだけ（`servedToolGroup` が null でないもの。入れたプラグインを含む）。
    グループに入らないツール（`spawnBackgroundChat` など、ほかのセッションを始めたり動かしたりするもの）と、毎回の許可の確認を
    残すツール（`NEVER_AUTO_APPROVED_TOOLS`：公開・アカウントでの操作）は 403 で断る（レビュー2周目）。それ以外は、エージェントが
    このコマンドを実行する前の確認が守りになる（auto モードでは MCP のツールと同じく判定される）。
  - セッションのグループを「学んだ」とは記録しない（MCP の道と違い、どの入口に繋いだかの証拠ではないため）。
  - 答えは MCP の `CallToolResult` の形（`content`、`isError`）。断られたときも 200 で `isError: true`
    （MCP の道と同じ扱い）。本体の形の誤りは 400、知らない名前は 404。
- **`mulmoterminal app`**（`bin/app.js`、`bin/app-command.js`）
  - `mulmoterminal app list`：呼べるアプリの名前・グループ・説明（`GET /api/tools`）。セッションでは絞らない（`/api/tools` の絞り込みはセルが登録したグループによるもので、呼び出しが見る `restrictedTo` とは違うため）。`--session` を付けたら断る。
  - 名前の無い呼び出しと、知らないオプションは、送る前に終了コード 2 で止める（レビュー1周目）。
  - `mulmoterminal app <ツール名> ['<引数の JSON>' | -]`：`-` は標準入力から読む。引数なしは `{}`。
  - セッションは `--session <id>`、なければ `MULMOTERMINAL_SESSION_ID`（エージェントのセルには入っている）。
    無ければ理由を言って終わる（終了コード 2）。
  - ポートは `--port`、`MULMOTERMINAL_PORT`、`PORT`、34567 の順（`room` と同じ）。名前を挙げたポートが 1〜65535 でなければ、既定に置き換えずに断る（起動の `readPort` と同じ規則。レビュー3周目）。
  - 答えの文を標準出力に出す。`isError` なら標準エラーに出して終了コード 1。

## テスト

- `test/server/routes/apps-call.spec.ts`：実際の HTTP で、呼べたツールが答えを返す、知らない名前は `isError`、
  `restrictedTo` の外は `isError`、本体の誤りは 400、セッションのグループを学ばない。
- `test/bin/app-command.spec.ts`：引数の解釈（JSON、`-`、なし、壊れた JSON）、セッションとポートの決め方、出力と終了コード。
- 知らない名前：broker は catch-all に回して 404 を内部エラーにするので、この口で今のツール一覧と照らして 404 と一覧の案内を返す。
- 壊して確かめた（どちらも赤）：セッションの絞りを無視する、名前を確かめない。
- 試験用サーバーで確かめた：`app list`、セッション無しは理由を出して終了コード 2、シェルのセルに `--session` で
  retouchPhoto を呼ぶとそのセルの結果に入る（終了コード 0）、知らない名前は 404 で終了コード 1、セッションのグループは学ばない。
- 文書：README、ガイド（en / ja）の「どのセルで使えるか」。Canvas は自動では開かない（それは part 3）。
