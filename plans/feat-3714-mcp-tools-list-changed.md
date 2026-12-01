# feat: tell running agents their GUI tool list changed (#3714, step 3)

#3714 の C（動的に読み込む）の 3。手順2（#3731）でサーバーは動いている間に台帳を読み直すようになったが、
すでに動いていたエージェントは起動時のツール一覧のままだった。MCP の `notifications/tools/list_changed` で知らせる。

## 調べたこと（使い捨てのサーバーで測った）

- POST はセッションを持たないまま（今の MT と同じ）、GET だけ SSE のストリームを返すサーバーを作った。
  - Claude Code は `Mcp-Session-Id` が無くても GET を開き、`list_changed` を受けると `tools/list` を取り直した。
  - codex（codex-cli 0.172.0）は GET を開かない。codex のセルは今までどおり起動し直すまで一覧がそのまま。
- このため、MCP をセッションを持つ作りに作り替えない。GET のストリームを持つだけにする。

## 変更

- `server/mcp/toolListStreams.ts`（新規）：GET の応答を開いたまま持ち、`notifyToolListChanged()` で全部に
  `list_changed` を書く。閉じたら忘れる。fetch 側の無通信切断を避けるため、25 秒ごとにコメント行を送る。
- `server/routes/mcp-routes.ts`：`GET /api/mcp/:sessionId` と `GET /api/mcp/:group/:sessionId` が
  ストリームを開く（不正な id は 400、知らないグループは 404、`Accept` に `text/event-stream` が無ければ SDK と同じく 406）。
  HEAD と DELETE は 405（HEAD は Express が GET の処理に回すので、開いたままにならないよう先に返す。CodeRabbit）。
- 上限（レビュー1周目）：GET は同一オリジンの守りの外なので、1セッション8本（超えたら古いものを閉じる。再接続で古い接続が
  残っていても新しい方を拒まない）、全体で256本（超えたら 429）。
- `server/mcp/broker.ts`：`tools: { listChanged: true }` を宣言する。
- `server/backends/boot-backends.ts`：台帳を読み直した後に知らせる。
- 文言：CLI、設定画面（5か国語）、ガイド（en / ja）、README、`docs/agent-capability-matrix.md`（行 26）。

## テスト

- `test/server/routes/mcp-tool-list-stream.spec.ts`：両方の URL で GET が開いたままになり、知らせが届く。
  閉じたストリームは忘れる。不正な id と知らないグループは何も開かない。DELETE は 405。
  initialize の答えが `listChanged: true` を含む。
- 壊して確かめた（どれも赤）：宣言を外す、書かない、閉じても忘れない、グループを確かめない、`Accept` を確かめない、
  古いものを閉じない、全体の上限を外す。
- 試験用サーバーで確かめた：GET を開いたまま `plugin add ./weather.tgz` で知らせが1回届き、
  `tools/list` に `fetchWeather` が出る。グループの URL で開いて `plugin remove` でも届く。

## 確かめられなかったこと

- MT に繋いだ本物の Claude Code での通し確認。このアカウントの Claude が週の上限に達していて、
  12月5日まで動かせない。使い捨てのサーバーでは GET を開いて取り直すことを確かめ済み。
- codex 以外のエージェント（cursor、copilot、agy、grok、muse）が GET を開くか。どれも今まで 405 を
  受けていたので、開かないなら変化は無い。
- 読み直しの後に知らせる配線（boot-backends.ts）はテストが無い。試験用サーバーで確かめた。
