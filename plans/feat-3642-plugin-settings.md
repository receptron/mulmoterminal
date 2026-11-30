# feat: Settings → Installed plugins (#3642, PR3)

## 目的

PR2 の CLI（`mulmoterminal plugin add / remove / list`）と同じことを、アプリの設定画面からできるようにする。
インストール処理は PR2 と同じく `@mulmoclaude/core` の `installRuntimePlugin` / `uninstallRuntimePlugin`。

## 決めたこと

- **確認は2段階**（ユーザーの判断）。CLI と同じ情報（名前・確定した版・出所・置き換える版）を見せてから入れる。
  1. `POST /api/plugins/runtime/install/plan { source }` — サーバが取得・検査し、`confirm` で計画を受け取って
     **断る**。パッケージのファイルも台帳も書かれない（core は空の `plugins/` を作ることがある。PR2 と同じ）。
     計画 `{ name, version, source, tgz, replaces }` を返す。
  2. `POST /api/plugins/runtime/install { source, plan }` — 1 で見せた計画を**丸ごと**送り返す。もう一度取得・検査し、
     core がロックの下でいま作った計画が、送られた計画と**全項目で**一致するとき（`samePlanView`）だけ `confirm` が
     許す。違えば 409 で断り、今の計画を返す（もう一度確かめてもらう）。
     - 最初は一致させる項目を並べていた。codex-cross-review で、1 周目に「置き換える項目」、2 周目に「記録される
       出所」が漏れていると指摘され、同じ規則への 3 件目で「並べる」をやめて「全部一致」に反転した。項目を足したのに
       `samePlanView` に足し忘れると、spec（各項目を1つずつ変えて不一致になることを、項目の一覧から作って確かめる）が赤になる。
- `POST /api/plugins/runtime/uninstall { name }`、`GET /api/plugins/runtime/ledger`（台帳の一覧）。
  - 一覧は台帳の項目に、起動時に読み込めたもの（`installedRuntimePlugins`、名前と版が一致するもの）の
    ツール名を重ねる。読み込めていない項目は「再起動すると読み込まれます（再起動後も出ないならログを見る）」。
- **同時に1つ**。インストールと削除はサーバ全体で1つずつ（core は台帳の同時書き込みを扱わず、後から書いた方が
  勝つため）。2つ目は 409。
- **守り**: POST は既存の同一オリジンの守り（`same-origin-guard.ts`）を通る。ゲートウェイ（トークンのポート）経由の
  要求は手元と区別できないが、ゲートウェイの利用者はシェルのセルで何でも動かせるので、権限は広がらない
  （ブループリントのインストールと同じ扱い）。リモートのセルへの転送からは外す（`NEVER_FORWARDED`。
  この機械に入れるものはこの機械の設定画面で決める）。
- **置き場所**: Settings → Models グループの MCP の次に「Installed plugins」タブ。ツールを足すものなので MCP の隣。
- MulmoClaude には対応する経路も画面もまだ無い（`docs/plugin-runtime.md`: CLI 未提供、手作業）。経路名は
  既存の `/api/plugins/runtime/*` に揃えた。

## 純粋な部分（spec で両方向を試す）

- 一覧の行の組み立て（読み込み済み・未読み込み・版違い・`source` 無し）。
- 要求の本文の解析（`source` / `tgz` / `name` の欠け・型違い・空・長すぎ）。
- 同時実行の鍵。

## 範囲外

- 再起動せずに反映すること（MulmoClaude と同じく、ツール一覧は起動時に1回作る）。
- 作者向けの雛形（PR4）。
