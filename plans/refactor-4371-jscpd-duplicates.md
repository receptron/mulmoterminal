# refactor: jscpd が検出した重複コード 12 件を解消する (#4371)

CI と同じ jscpd 5.0.12 を同じ引数で実行し、アラート 12 件の対を特定した。挙動は変えない。単独で戻せる単位で 4 つの PR に分ける。

## 1. 同一オリジンの確認（#291）

`refuseForeignOrigin(req, res, isAllowedOrigin)` を `server/routes/same-origin-guard.ts` に置く。判定は今までどおり
`requestOriginAllowed` で、断ったときに 403 を送るところまでを一つにする。報告された google と data-source-keys に加え、
同じブロックを持つ `dirRequest.ts`、`remoteHost/routes.ts`、同じファイルの `sameOriginGuard` も使う。
一行で `return res.status(403)…` と書くルートは、形が違い報告もされていないので触らない。

## 2. サーバー側の残り（#290、#292、#299、#301）

- `SpawnDeps` は `ActivityEffectDeps` を継承し、同じ 4 つの関数を書き直さない。
- data-source-keys の「知らない id なら 404」を一つの関数にし、保存と削除が使う。
- insights の `gh` 呼び出しとエラー文を `server/git/insights-gh.ts` に置き、CI と deploys が使う。
- ShapeScript の書き出し 2 つは、答えのパスを絶対パスにする処理を共有する。

## 3. 文字の箱を持つダイアログ（#302、#303、#304）

`PreviewCodeBlockDialog.vue` と `TerminalHistoryDialog.vue` の、開いたときのフォーカス、閉じたときの戻し先、コピーと
その知らせを一つの composable にする。開いたときのキャレットの位置（先頭か末尾か）は呼び出し側が決める。

## 4. 画面の小さな部品（#295、#297、#300、#305）

- `GithubIcon` と `NpmIcon` の `svg` の枠を一つの部品にする。
- 端末のリンクの文字、範囲、装飾を一つの関数で作る。xterm は渡された装飾を書き換えるので、リンクごとに新しく作る。
- 起動フォームの閉じるボタンを一つの部品にする。
- 起動の emit のうち、フォームとパネルで同じものを一つの型にする。

## 検証

旧コードを別の作業ツリーに出し、生成した入力で新旧を並べて走らせて結果を丸ごと比べる。変更した場所を一つずつ壊し、
比較が差を出すことも確かめる。最後に jscpd を CI と同じ引数で実行し、対が消えたことを見る。
