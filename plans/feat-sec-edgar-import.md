# SEC EDGAR の財務の数字を取り込む（#4004）

#3984 の一部。`importData` の取り込み元に SEC EDGAR の XBRL 財務データを足す。

## API（2026-12-12 に公式文書と実際の応答で確認）

- 認証は無い。ただし公平な利用の方針（`https://www.sec.gov/os/accessing-edgar-data`）が、自動の取得に User-Agent で
  名乗ることを求める。見本は `Sample Company Name AdminContact@<sample company domain>.com`。上限は毎秒 10 回。
  User-Agent が空だと 403 の HTML が返る（確かめた）。
- 会社の一覧 `https://www.sec.gov/files/company_tickers.json`（約 800 KB）:
  `{"0":{"cik_str":320193,"ticker":"AAPL","title":"Apple Inc."}, …}`。一社に複数のティッカーがある。
- 財務 `https://data.sec.gov/api/xbrl/companyfacts/CIK##########.json`（CIK は 0 埋め 10 桁。Apple で約 3.9 MB）:
  `{ cik, entityName, facts: { "us-gaap": { <concept>: { label, description, units: { USD: [{ start?, end, val, accn, fy, fp, form, filed, frame? }] } } }, "ifrs-full": …, dei: … } }`。
  XBRL の無い CIK は 404 と XML の本文。
- 読み方の罠（Apple の応答で確かめた）:
  - `fy` は**届出の**年度で、値の年度ではない。10-K は前の年の値も比較として載せるので、期間は `start` / `end` で決める。
  - 10-K の中に四半期の内訳（3 か月の期間）も入っている。年の値は期間がおよそ 1 年のもの、または時点（`start` が無い）。
  - 同じ数字のタグが年によって変わる（Apple の売上は 2018 年まで `Revenues`、以後は `RevenueFromContractWithCustomerExcludingAssessedTax`）。

## 連絡先

- 利用者が自分のメールアドレスを設定画面に保存する（環境変数 `SEC_EDGAR_CONTACT` が優先）。User-Agent は
  `MulmoTerminal <メールアドレス>`。空白を含まないので、今のキーの入力検査のまま通る。メールアドレスの形でなければ、
  取得の前に理由を言って止める。
- 設定画面ではキーではなく連絡先として見せる: `DataSource` に `credential: "contact"` を足し、欄の名前・見本・
  リンクの文言を変え、SEC に送られることを書く。取り込みの道具の「キーが無い」案内も連絡先の言い方にする。

## 設計

- 取り込み元 `sec`。
- **search**: 10 桁以下の数字は CIK、それ以外はティッカー（完全一致を先に）か名前の言葉（すべて含む）で一覧を引く。
  一社にまとめ、`CIK | ティッカー | 名前` を最大 20 件。
- **fetch**: `tableId` は CIK。`companyfacts` を取り、年次の届出（10-K・20-F・40-F とその訂正、`fp` が `FY`）の
  事実だけを残す。期間が 330〜380 日のものか時点のもの。同じ（分類・タグ・単位・期間）は `filed` の新しいものを残す。
  - 先頭の表: 主要な数字。指標ごとに候補のタグを順に見て、決算期末ごとに最初に値があるタグを使う。
    列は `metric, period_end, value, unit, concept, form, filed`。
  - `facts`: 年次の全項目。`taxonomy, concept, label, unit, period_start, period_end, value, form, filed, accession`。
  - `surveyYears`（2024 か 2015-2024）は決算期末の年で絞る。
- 要求の間は 200 ミリ秒（上限の半分）。上限は一覧 8 MB、財務 128 MB、60 秒。連絡先は失敗の文面から消す。
- 出典: SEC の公開データ。`Source: U.S. Securities and Exchange Commission, EDGAR (XBRL company facts)` を添える。

## 範囲外

- 四半期の数字、届出の本文、frames（全社横断）。
