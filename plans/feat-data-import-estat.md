# 外部データの取り込みの道具と e-Stat（#3986）

#3984 の子 2。#3985（API キーの保存場所）の上に作る。

## 何を作るか

- **道具 `importData`**（ホスト側の道具、`external` 群）。動作は二つ:
  - `search` — `source` と検索語（任意で調査年）から、統計表の候補を返す（表 ID、表名、統計名、提供機関、調査日、更新日）。
  - `fetch` — `source` と表 ID から表を取り、作業領域の `artifacts/data/<source>/` に CSV で保存して、
    その絶対パス・行数・列名・出典を返す。CSV は `presentSpreadsheet` の CSV 読み込みにそのまま渡せる。
- データ源は差し込み式: `{ id, search(query), fetch(id) }` の形の器を `common/dataSources.ts` の一覧と対にする。
  最初は e-Stat だけ。
- **e-Stat**（API 3.0、JSON）:
  - 検索は `getStatsList`、取得は `getStatsData`。`RESULT.STATUS` が 100 以上なら失敗（100 は ID 不正）。
  - 取得した表は、分類ごとの見出し（`CLASS_OBJ` のコードを名前に引き直す）＋時間＋単位＋値の縦長の表に直す。
    この変換は純粋な関数に切り出し、正常と異常（欠けた分類、注記記号の値、単一要素が配列でなく物で来る形）を試す。
  - 行数には上限を置き、超えたら（`NEXT_KEY` がある）途中で止めたと返す。
  - 出典表示: 規約の文言「このサービスは、政府統計総合窓口(e-Stat)のAPI機能を使用していますが、サービスの内容は国によって保証されたものではありません。」
    を、表名・提供機関・取得日時と一緒に返す。スキルが表に「出典」シートを作ってそこに書く。
- キーは `createDataSourceKeyStore().key("estat")`。無ければ、設定 → 連携 → データの取り込み で入れるよう案内して止まる
  （環境変数 `ESTAT_APP_ID` でもよいと添える）。キーはどの返答・ログ・エラー文にも出さない
  （URL に `appId` が入るので、エラー文に URL を載せるときは `appId` を伏せる）。
- 通信は `AbortController` で時間切れを付ける。

## 同梱スキル `mulmoterminal-data-import`

「〇〇の統計が欲しい」から、探す → 候補を見せて選んでもらう → 取る → 表とグラフ。
分析は `mulmoterminal-data-analysis` に引き継ぐ。見つからないときは「データ源の追加要望」の issue を案内する。
`common/bundledSkills.ts` の `BUNDLED_SKILL_NAMES` に足す。設定の「データの取り込み」節に起動ボタンを置く。

## 要望のひな形

`.github/ISSUE_TEMPLATE/data_source_request.yml`: 欲しいデータ、提供元、用途、公開の有無、API の有無。

## 決めたこと

- 道具名 `importData`、群は `external`（第三者の API に触れる）。MulmoClaude に対応物は無い。
- スキル名 `mulmoterminal-data-import`。
- 出典は「出典」シートに書く（CSV の中には書かない。CSV に注記行を混ぜると読み込みが崩れる）。

## 確かめ方

- e-Stat の応答の変換と URL 組み立ては純粋な関数として正常・異常の両方を試す。通信は差し替える（キーなしで通る）。
- 経路と道具の配線（群の分類、遠隔ホストへの転送の判断）を既存の検査に載せる。
- 実際の ID で、人口推計か消費者物価指数を一つ、表とグラフまで通す（ID はユーザーの手元のものを使う）。
- ID が未設定のとき、設定画面の場所を案内して止まることを確かめる。
