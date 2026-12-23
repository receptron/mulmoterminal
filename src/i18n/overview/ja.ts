// The Overview screen (#4225), and the question pane it shares with the grid.
export const overviewJa = {
  overview: {
    title: "まとめ",
    close: "まとめを閉じる",
    loading: "読み込み中…",
    loadFailed: "待っているものを読めませんでした。少し後にもう一度読みます。",
    waitingTitle: "あなたに聞きたいこと {count} 件",
    nothingWaiting: "いま、あなたに聞きたいことはありません",
    projectsTitle: "プロジェクト",
    noProjects: "動いているエージェントはありません。",
    projectWaiting: "{count} 件があなたの返事待ち",
    projectWorking: "{count} 件が進行中",
    projectIdle: "進行中の仕事はありません",
    separator: "、",
    terminalOnly: "ターミナルでしか答えられない確認で止まっています（多くは許可の確認です）。",
    answerInTerminal: "この質問は、ターミナルで答えてください。",
    openTerminal: "ターミナルを開く",
    notInGrid:
      "このターミナルは、まだグリッドにありません。グリッドを開くと、空きがあれば追加されます。追加されないときは、空のセルの再開リストからセッションを選んでください。",
    sending: "答えを送っています…",
    sent: "答えました。作業が続きます。",
    yourWords: "書いた内容:",
    asked: {
      recommended: "おすすめ",
      why: "理由",
      putAway: "この質問を片付ける",
      putAwayDone: "片付けました。",
      failure: {
        undelivered:
          "答えはまだ届いていません。ターミナルが動いていないか、上にスクロールしたままか、分割されているか、そこで別の質問が開いています。ターミナルを開いてから、もう一度答えてください。",
        unknown: "答えは届いたかもしれませんが、確かではありません。先にターミナルを確かめてください。もう一度答えると、二重に届くことがあります。",
        gone: "この質問は、もう終わっています。",
        sending: "この質問への答えを、いま送っているところです。",
        unsaved: "答えをこのマシンに保存できなかったため、送っていません。もう一度試してください。",
      },
    },
  },
  questionPane: {
    title: "質問",
    empty: "いま聞かれていることはありません。このセッションが質問すると、自動で開きます。",
    send: "送る",
    ownWords: "自分の言葉で答える",
    sendWords: "この内容で答える",
    ownWordsNote: "質問の「Type something」の欄に入力され、あなたの答えとして届きます。",
    keysNote: "ここで答えると、ターミナルのキーが押されます。ターミナルで直接答えることもできます。",
    failure: {
      closed: "この質問はもう画面にありません。別の場所で答えたか、取り消されています。",
      "bad-picks": "選んだ内容が質問に合いませんでした。質問が変わったかもしれません。もう一度試してください。",
      unwritable: "ここからはこのターミナルに入力できません。サーバーの再起動より前から動いているので、ターミナルで答えてください。",
      partial: "答えの一部だけが届いたところで中断しました。いまの状態がここからは分からないので、続きはターミナルで答えてください。",
    },
  },
};
