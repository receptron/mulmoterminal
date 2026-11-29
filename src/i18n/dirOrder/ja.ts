export const dirOrderJa = {
  intro:
    "起動画面に出るディレクトリを、その表示順で並べています。数値は各ディレクトリの orderPriority で、1000 ごとのまとまりに分けています。上下はまとまりの中で隣と入れ替え、別のまとまりへ移すとその末尾に入ります。",
  blockHeading: "{start} – {end}",
  unsetHeading: "優先度なし（優先度のあるものの後ろ）",
  empty: "まだディレクトリがありません。どこかでターミナルを開くとここに出ます。",
  moveUp: "{name} を上へ",
  moveDown: "{name} を下へ",
  moveToBlock: "{name} のまとまり",
  addTo: "追加先…",
  addToNamed: "{name} をまとまりに追加",
  failed: "並び順を保存できませんでした。一覧は今ディスクにある値を表示しています。",
  readFailed: "{names} を読み込めなかったため、まだ並べ替えできません。",
  retry: "もう一度読む",
  note: "値はキーが今あるファイルに書きます。どちらにも無いときは .mulmoterminal.local.json に書きます。",
};
