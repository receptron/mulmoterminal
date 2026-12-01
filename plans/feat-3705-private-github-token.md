# feat: install a plugin from a private GitHub repository (#3705)

## 問題

`mulmoterminal plugin add github:<owner>/<repo>#<tag>` と設定画面の Installed plugins は、非公開リポジトリの
リリースから入れられず、GitHub の 404 で終わっていた。`@mulmoclaude/core` の `installRuntimePlugin` は
`githubToken` を受け取れば非公開リポジトリにも届くが、MulmoTerminal は渡していなかった。

## 決めたこと（ユーザーの判断：案 1）

- 環境変数 `GITHUB_TOKEN` を読んで core に渡す。CLI はコマンドを実行したシェルから、サーバー（設定画面）は
  起動時に一度読む。MulmoClaude の `docs/plugin-runtime.md` の例（`githubToken: process.env.GITHUB_TOKEN`）と同じ。
- `gh auth token` を試すこと（案 2）と、設定に保存する欄（案 3）は入れない。

## 変更

- `bin/github-token.js`（純粋）
  - `githubTokenFrom(env)`: `GITHUB_TOKEN` を読む。前後の空白は削り、空なら渡さない。
  - `privateRepositoryHint(source, error, tokenSent, whereToSet)`: GitHub のソースが 404 で失敗し、トークンを
    送っていなかったときだけ、1行の案内を返す。GitHub は見せない非公開リポジトリにも 404 を返すので、エラー文
    だけでは「そのリリースは無い」と読めてしまうため。トークンを送った後の 404、npm のソース、404 以外の失敗には
    何も足さない。
  - サーバーはすでに `bin/*.js` を読み込んでいるので（`bin/instances.js` など）、CLI とサーバーで同じ規則を共有する。
- CLI（`bin/plugin.js`）: トークンを core に渡し、失敗したときは案内を1行足す（「in this shell」）。
  使い方の表示にも `GITHUB_TOKEN` を足す。
- 設定画面（`server/routes/runtime-plugin-install-routes.ts`）: Check と Install の両方でトークンを渡し、
  失敗の文に案内を足す（「before starting MulmoTerminal」）。トークンは `plugins-registry.ts` が起動時に読んで渡す。
- ガイド（en/ja）と README に、非公開リポジトリの場合を書く。

## 漏らさないこと

トークンは core が GitHub の API への要求の `authorization` にだけ載せる。台帳には `source` だけが書かれる。
CLI の出力と、ルートの応答にトークンが出ないことを spec で確かめる。

## テスト

- `test/bin/github-token.spec.ts`: 読む・読まない（未設定、空、空白、別の名前）、案内を出す・出さない（トークン
  あり、npm、403、資産の数の誤り、`HTTP 4040`、文字列でないソース）。
- `test/bin/plugin.spec.ts`: トークンが `Bearer` で送られ、出力に出ないこと。無いときは `authorization` が無く、
  案内が出ること。npm の 404 には出ないこと。
- `test/server/routes/runtime-plugin-install-routes.spec.ts`: Check と Install の両方で同じことを確かめる。
- 非公開リポジトリへの実際のインストールは、#3705 を立てる前に core に直接トークンを渡して確かめてある。
