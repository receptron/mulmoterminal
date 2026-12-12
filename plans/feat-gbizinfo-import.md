# gBizINFO の法人情報を取り込む（#3999）

#3984 の一部。`importData` の取り込み元に gBizINFO（経済産業省・デジタル庁の法人情報）を足す。

## API（2026-12-12 に仕様書 `https://api.info.gbiz.go.jp/hojin/v3/api-docs` で確認）

- 基底 `https://api.info.gbiz.go.jp/hojin`、GET のみ、JSON。トークンは要求ヘッダ `X-hojinInfo-api-token`。
  トークンは無料の Web API 利用申請（`https://info.gbiz.go.jp/hojin/various_registration/form`）で発行される。
- 末尾にスラッシュがあると誤りになる。トークンが無いと 500 が返るという報告がある。
- 検索 `/v2/hojin?name=…`（部分一致）または `corporate_number=…`（完全一致）、`page`（1〜10）、`limit`（0〜5000）。
  応答は `{ id, message, errors: [{item, message}], "hojin-infos": [{ corporate_number, name, location, status, update_date, … }] }`。
- 法人番号ごと: `/v2/hojin/{n}`（基本）、`/finance`、`/subsidy`、`/procurement`、`/patent`、`/certification`、
  `/commendation`、`/workplace`。どれも `hojin-infos[0]` の下に該当区分が入る。各項目に `meta-data.source`（出典元）。
  `meta-data` は `metadata_flg=true` を付けたときだけ返る（既定は `false`）ので、法人番号ごとの要求には必ず付ける。
- 仕様書の試用トークンは「このページでの動作確認でのみ使用」とあるので、このリポジトリの確認には使わない。

## 利用規約

- 公式の利用規約ページは自動取得を拒む（Cloudflare）ため、二次情報で確認した形を使う: 政府標準利用規約（第 2.0 版）に準拠、
  出典は「『Gビズインフォ』（経済産業省）」と URL、加工したときは「〜を加工して作成」と書く。
  表に組み直すので加工にあたるとみなし、`『Gビズインフォ』（経済産業省）（https://info.gbiz.go.jp/）を加工して作成` を添える。
- 利用は申請時に申告した目的の範囲内。利用者自身のトークンで使うので、目的は利用者が申告したもの。

## 設計

- 取り込み元 `gbiz`、`DATA_SOURCES` に足す（環境変数 `GBIZINFO_API_TOKEN`）。設定画面の名前は 5 言語。
- `fetchBounded` に要求ヘッダを渡せるようにする（トークンを URL でなくヘッダで送るため）。
- **search**: 13 桁の数字なら法人番号、それ以外は会社名で `/v2/hojin` を `limit=30` で引く。
  候補を `法人番号 | 名前 | 所在地 | 状態 | 更新日` で並べ、選んでもらう。`surveyYears` は受け付けない。
- **fetch**: `tableId` は 13 桁の法人番号。基本と 7 区分を 1 秒ずつあけて取り、中身のある区分ごとに表にする。
  - 先頭の表（接尾辞なし）: 概要。`区分, 項目, 値` で基本情報と職場情報。
  - `finance`: `回次, 項目, 値, 単位`（主要な経営指標）、`shareholders`: 大株主。
  - `subsidy` / `procurement` / `patent` / `certification` / `commendation`: 1 件 1 行、最後の列に出典元。
- 要求の間隔は日本銀行・EDINET と同じ `requestPacer` で 1 秒。上限は 1 要求 16 MB / 30 秒。
- トークンは失敗の文面から `keyRedaction` で消す（ヘッダで送るので URL には載らないが、念のため）。
- 保存先 `data/gbiz/<法人番号>-<区分>-<時刻>.csv`。

## 範囲外

- 期間を指定した更新情報（`updateInfo`）、v1、条件での絞り込み検索（資本金・従業員数など）。
- 実際の API での確認は、利用者のトークンが設定されてから行う。
