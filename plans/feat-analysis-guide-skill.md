# データ分析に不慣れな人を案内する同梱スキル（#3988）

#3984 の子 3。#3986（取り込み）の後。

## 何を作るか

同梱スキル `mulmoterminal-analysis-guide`。漠然とした依頼（「売上が落ちた理由を知りたい」）から、
確かめられる問い → データと手法 → 計算（`mulmoterminal-data-analysis` に任せる）→ 落とし穴の確認つきの
平易な説明、までを案内する。このスキル自身は計算しない。

## 決めたこと

- **名前**: `mulmoterminal-analysis-guide`（issue の仮名のまま）。
- **落とし穴の確認項目**: 相関と因果、件数の少なさ、平均が分布を隠す、データに誰が入っていないか、
  定義や条件の変化、たくさん見た中の一つの驚き、の六つ。統計の教科書を網羅するのではなく、
  不慣れな人が言い過ぎる典型に絞る。件数の目安は「1 群 30 程度」を一言だけ置き、検定の名前は出さない。
- **設定画面の起動ボタン**: 置かない。CLAUDE.md の規則は「Settings の節を持つ（設定を書く）スキルは
  その節から起動」で、このスキルは設定を書かない。`mulmoterminal-data-analysis` と同じ扱い。
- **計算の受け渡し**: 問いが決まったら `mulmoterminal-data-analysis` の手順に従う、と書くだけにし、
  その手順を写さない（二か所に同じ手順があると片方だけ直される）。
- **データが無いとき**: `mulmoterminal-data-import` に従う。見つからなければそのスキルのデータ源要望へ。

## 変えるファイル

- `server/skills/mulmoterminal-analysis-guide/SKILL.md`（新規）
- `common/bundledSkills.ts` の `BUNDLED_SKILL_NAMES` に追加
- `test/server/infra/fs/install-bundled-skills.spec.ts` の設定を書かないスキルの一覧に追加
- `CLAUDE.md` の同梱スキルの列挙に一句
- `docs/guide/{en,ja}/spreadsheet.md` の分析の節から案内（頼み方の例）

## 確かめ方

- spec: 同梱スキルの一覧とディスクの一致、ルータの対象外であること（既存の spec が見る）。
- スキルの評価: 「売上が落ちた理由を知りたい」から通す。相関から因果を言いたくなる例、件数が少ない例で
  言い過ぎないこと。`mulmoterminal-skill-eval` の形でタスクを用意し、結果を PR に書く。
