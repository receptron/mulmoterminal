# refactor: CommandCell と LauncherCell の CellShell 配線を共有して duplicate-code アラートを解消する (#3793)

#3778・#3787 の続きで、code scanning に残る jscpd の重複 3 件はすべて `CommandCell.vue` と `LauncherCell.vue` の間にある。

## 何が重複しているか

jscpd はこの 2 つの SFC を `html` として数えていて、重なっているのはテンプレートの次の 3 か所。

1. grid から受け取って `CellShell` にそのまま渡す props の並び
2. ヘッダの「リモートの印」と「終わった後にもう一度動かす」ボタン
3. 端末の出し分け: リモートが消えていれば知らせを出し、つないでよければ端末を出し、ホスト一覧の返事を待つ間は何も出さない

この 3 つは 1 つずつ外しても重複が残る（jscpd を CI と同じ引数で回して測った）。そのため 3 つとも共有する。

## 変更

- **props の並び**: `cellChromeBinding.ts` に `cellShellGridProps(props, thumbnail)` を置き、両セルは `v-bind="gridProps"` で渡す。
  - 何を動かすか、どこで動かすか、終わった点の呼び名は各セルのテンプレートに残す。
  - 型は Vue が解決した後の props に合わせる。boolean の props は、指定がなければ false になる。
- **ヘッダの操作**: `CellRunAgain.vue` を置く。ボタンの文言（再実行 / 再起動）は呼び出し側が渡す。
- **端末の出し分け**: `RemoteHostGate.vue` を置き、端末を slot で受け取る。
  - 同じ分岐を書いていた `TerminalCell.vue` もこれを使う。
  - `ref="termRef"` は slot の中でも呼び出し側の ref のまま。
- 要約パネルは `CommandCell` にしかないので、そのまま残す。

## 検証

- 振る舞いが同じであることは、旧コード（`main` の写し）と新コードを並べて確かめる:
  - 生成した props・ホスト一覧の状態（あり / なし / 失敗 / 未応答）・操作列で両セルを新旧それぞれマウントする。
  - 操作は終了、ボタン押下、props 変更、path-problem、session。
  - 毎手、DOM（teleport 先を含む body 全体）、emit、`showHint` の呼び出しを比べる。
  - 比較から外すのはコメントノードとイベントの時刻だけ。
  - 渡す値や分岐をわざと壊した版を混ぜ、比較が不一致を出すことを確かめる。
- `TerminalCell` 側は、既存の `TerminalCellRemote*.spec.ts` が gate を壊した版で落ちることを確かめる。
- 実アプリ（`verify-mulmoterminal` の検証用サーバー）で、コマンドセルとランチャーセルを動かす:
  - 終了 → もう一度動かす。
  - 拡大、縮小表示、ペインのボタン。
- `yarn format` → `yarn lint` → `yarn build` → `yarn typecheck` → テスト。
- jscpd を CI と同じ引数でローカル実行し、重複が無いことを確かめる。
