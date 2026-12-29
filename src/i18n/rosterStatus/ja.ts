export const rosterStatusJa = {
  attention: {
    working: "実行中",
    blocked: "入力待ち",
    done: "完了",
    idle: "待機",
    background: "裏で作業中",
  },
  /** A session that reads as running and has gone quiet (#4387). */
  quiet: "{minutes}分以上、何も報告がありません。止まっているか、ビルドのような長い処理を待っているのかもしれません。",
  /** How hard a working roster row is working (#4387). */
  burner: {
    simmer: "弱火: 裏で動く作業だけが残っています",
    cook: "中火: エージェントが作業中です",
    burn: "強火: 多くのエージェントが同時に動いているか、CPU の高い状態が続いています",
    withAgents: "{level}(直近1分に動いたエージェント: {count})",
  },
  /** One burner per project above the roster (#4387). */
  stove: {
    label: "プロジェクト",
    needsYou: "入力待ち",
    waiting: "入力待ち {count}",
    sessions: "{count} セッション",
  },
};
