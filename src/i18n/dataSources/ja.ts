// 設定の「データの取り込み」（#3985）。主バンドルを行数の上限に収めるため言語ごとに分け、各バンドルが `settings` に展開する。
export const dataSourcesJa = {
  dataSources: {
    intro:
      "分析のためにエージェントが取り込む外部データの API キーです。エージェントが提供元を検索し、選んだ表を CSV で取得して、出典付きの表計算として表示します。キーはこのマシンに保存され、二度と表示されません。",
    sources: {
      estat: "e-Stat（政府統計の総合窓口）",
      edinet: "EDINET（有価証券報告書などの開示書類）",
      gbiz: "gBizINFO（法人の補助金・調達・特許などの情報）",
      houjin: "法人番号（国税庁。法人の登記上の名前・所在地と変更の履歴）",
      fred: "FRED（米国の経済時系列）",
      sec: "SEC EDGAR（米国企業の財務の数字）",
    },
    origin: { env: "環境変数 {env} で設定済み", settings: "ここで保存済み", none: "未設定", unknown: "状態を読めませんでした" },
    getKey: "キーを取得する",
    aboutContact: "連絡先が要る理由",
    contactLabel: "{name} の連絡先メールアドレス",
    contactPlaceholder: "メールアドレスを入力",
    contactPlaceholderReplace: "置き換えるには新しいメールアドレスを入力",
    contactNote: "SEC EDGAR にキーはありませんが、自動で取得する人に連絡先を名乗ることを求めています。このメールアドレスは要求のたびに SEC へ送られます。",
    keyLabel: "{name} の API キー",
    placeholder: "キーを貼り付け",
    placeholderReplace: "置き換えるには新しいキーを貼り付け",
    save: "保存",
    retry: "もう一度読む",
    askSkill: "データを探す",
    askSkillHint: "欲しいデータを聞き、提供元を検索し、選んだ表を表計算で表示するエージェントを始めます。表を選ぶまでは何も取得しません。",
    remove: "削除",
    confirmRemove: "{name} の保存済みのキーを削除しますか？",
    envWins: "サーバーの環境変数に {env} があるため、ここで保存したキーより優先されます。",
    storage:
      "キーは config.json とは別の ~/.mulmoterminal/data-source-keys.json に、あなたのアカウントだけが読める形で保存されます。Windows ではこの保護が効きません。",
  },
};
