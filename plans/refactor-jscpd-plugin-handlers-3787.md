# refactor: エディタ系プラグインの View と操作ハンドルの duplicate-code アラートを editorKit で共有化する (#3787)

#3778 の続き。`plugins/` 配下に残る jscpd の重複を `plugins/editorKit` に寄せて解消する。
`CommandCell` / `LauncherCell` は別 PR。

## 変更

- **View の props / emits**: 5 つの `View.vue`（animateVector / editVideo / composeLayers / drawVector / retouchPhoto）が
  同じ `defineProps` / `defineEmits` を書いていたので、型を `editorKit/viewProps.ts` に置いて import する。
  SFC コンパイラは import した型を解決して同じ実行時宣言（`props` と `emits`）を出す。
- **描画の間引き**: composeLayers と retouchPhoto の `schedulePaint`（次のアニメーションフレームで一度だけ描く）を
  `editorKit/oncePerFrame.ts` にする。描く中身はそれぞれの View に残す。
- **ポインタ位置**: 画面上のポインタを面の単位に直す処理を `editorKit/pointerDrag.ts` の `pointerOn`
  （と `measurableBox`）にする。LayerHandles / PointEditor / TransformHandles / PenLayer と、
  CropOverlay / MaskHandles の箱の取得が使う。
- **ドラッグの持ち主**: 「一度に一つ、始めたポインタが持つ」ドラッグの開始・終了・取り消し・アンマウント時の確定を
  `usePointerDrag` にする。ドラッグの状態は呼び出し側の `ref` に置いたまま渡すので、
  中身が ref によってリアクティブになる性質（取り消しで emit される開始時の値もそう）は今と同じ。
  ハンドルを掴んだときの `stopPropagation` や、ドラッグ中かどうかを先に見る判定は呼び出し側に残す。
- **矢印キーの向き**: 5 つのハンドル部品にあった `KEY_DIRECTIONS` を `editorKit/arrowKeys.ts` の
  `ARROW_DIRECTIONS` にする。

## 検証

- 振る舞いが同じであることは、旧コードを作業領域に写して新旧を並べて確かめる:
  - ハンドル 6 部品を新旧それぞれマウントし、生成したポインタ / キー操作の列を同じ順に流す。
    emit の列（値と、値がリアクティブかどうか）、DOM、親へ伝わったか、`preventDefault` されたかを毎手比べる。
  - 面の大きさがゼロの場合と、縦横比が変わる場合も含める。
  - `View.vue` は SFC コンパイラの出力から実行時の `props` / `emits` を取り出して比べる。
  - `oncePerFrame` は旧 `schedulePaint` の形と、偽の `requestAnimationFrame` の上で比べる。
  - わざと壊した版を混ぜ、比較が不一致を出すことを確かめる。
- 新しい部品には `test/plugins/editorKit/{pointerDrag,oncePerFrame}.spec.ts` を置く。
- 実アプリ（`verify-mulmoterminal` の検証用サーバー）で、cell に drawVector / composeLayers / retouchPhoto のカードを出す。
  - 移動、拡大縮小、点の編集、ペン、トリミング、マスクのハンドルを実ブラウザでドラッグし、値が変わることを見る。
  - 読み直し後にも確定した値が残ることを見る。
- `yarn format` → `yarn lint` → `yarn build` → `yarn typecheck` → プラグインのテスト。
- jscpd を CI と同じ引数でローカル実行し、対象の対が消えたことを確かめる。
