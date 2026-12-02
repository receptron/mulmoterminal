# refactor: 純粋な補助関数とサーバールートの duplicate-code アラートを共有化で解消する (#3778)

`duplication-scan`（jscpd 5.0.12）の open アラートは 24 件。対は CI と同じ引数でのローカル実行で特定した
（`plans/refactor-jscpd-duplicates-3069.md` と同じ手順）。この PR は純粋な補助関数とサーバールートの分だけを扱う。
プラグインのドラッグ処理と `View.vue` の props、`CommandCell` / `LauncherCell` は実機での確認が要るので別 PR。

## 変更

- **数値の補助**: プラグイン間で同一の `clamp` / `isUsableNumber` を `plugins/editorKit/numbers.ts` に置き、
  retouchPhoto（crop / masks / geometry / filters / adjustments）、drawVector/objects、composeLayers/layers、
  editVideo（clipEditing / timeline / textEditing）が import する。報告されていないコピーも同じ規則なので含める。
  `+ 0` を足す版（animateVector/animation.ts、editVideo/edit.ts）は別の関数なので触らない。
  drawVector と composeLayers の `numberIn` は `+ 0` の有無で違うので、それぞれ残す。
- **smoothstep**: retouchPhoto の effects / pixels / tiltShift にある私的なコピーをやめ、`ramp.ts` の公開版を使う。
  公開版は `edge1 <= edge0` のときだけ挙動が違う（段差を返す）。3 ファイルの呼び出しはどれも
  `edge0 + 正の定数` を渡し、edge0 は範囲を持つ調整値から作られるので、その分岐には届かない。
- **transcript**: `chatPage.ts` が `readTurn` を export し、`TranscriptPane.vue` は自前のコピーをやめて import する。
- **設定画面 API**: `botJobTokensApi.ts` と `installedPluginsApi.ts` の `call` / `malformed` を
  `src/components/settings/settingsApiCall.ts` に寄せる。失敗時は本文も返し、installed-plugins 側はそこから
  `plan` を読む。既定のタイムアウトはそれぞれの呼び出し側が渡す（bot-tokens は未指定のまま = fetch 側の既定）。
- **remoteHostsRoutes**: 「設定済みホストを探し、無ければ 404」を一つの関数にし、3 ルートが使う。
- **端末書き込みルート**: chat 送信と reply の冒頭（同一オリジン確認 → 403、リクエスト読み取り → 失敗ならその status）を
  `server/routes/typedTextRequest.ts` の一つの関数にする。

## 検証

- 振る舞いが同じであることは、旧コードを作業領域に写して新旧を生成入力で並べて走らせ、結果を丸ごと比較して確かめる
  （数値補助、smoothstep を使う 3 ファイルの公開関数、readTurn、設定 API の call、両ルート）。
- `yarn format` → `yarn lint` → `yarn build` → `yarn typecheck` → `yarn test`。
- jscpd を CI と同じ引数でローカル実行し、対象の対が消えたことを確かめる。
