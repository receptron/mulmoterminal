// The Overview screen (#4225), and the question pane it shares with the grid.
export const overviewEn = {
  overview: {
    title: "Overview",
    close: "Close Overview",
    loading: "Reading…",
    loadFailed: "Could not read what is waiting. Trying again shortly.",
    waitingTitle: "Waiting for you: {count}",
    nothingWaiting: "Nothing needs you right now",
    projectsTitle: "Projects",
    noProjects: "No agents are running.",
    projectWaiting: "{count} waiting for you",
    projectWorking: "{count} working",
    projectIdle: "Nothing in progress",
    separator: ", ",
    terminalOnly: "It has stopped for a decision only its terminal can take, usually a permission.",
    answerInTerminal: "This one has to be answered in its terminal.",
    openTerminal: "Open the terminal",
    notInGrid:
      "Its terminal is not in the grid yet. Opening the grid adds it when there is room. If it is not added, pick the session from the resume list of an empty cell.",
    sending: "Sending your answer…",
    sent: "Answered. The work goes on.",
    yourWords: "You wrote:",
    asked: {
      recommended: "Recommended",
      why: "Why",
      putAway: "Put this question away",
      putAwayDone: "Put away.",
      failure: {
        undelivered:
          "Your answer was not typed in. The terminal is not running, is scrolled back or split, or has another question open. Open the terminal, then answer again.",
        unknown: "Your answer may have arrived, but that is not certain. Look at the terminal first: answering again could send it twice.",
        gone: "This question is no longer open.",
        sending: "An answer to this question is being sent already.",
        unsaved: "Your answer could not be saved on this machine, so it was not sent. Try again.",
      },
    },
  },
  questionPane: {
    title: "Question",
    empty: "Nothing is being asked right now. The pane opens by itself when this session asks something.",
    send: "Send",
    ownWords: "Answer in your own words",
    sendWords: "Answer with this",
    ownWordsNote: "Typed into the question's own “Type something” field, so it comes back as your answer.",
    keysNote: "Answering here presses the keys in the terminal. You can still answer the dialog directly.",
    failure: {
      closed: "That question is no longer the one on screen — it was answered or cancelled elsewhere.",
      "bad-picks": "Those choices did not fit the question. It may have changed — try again.",
      unwritable: "This terminal cannot be typed into from here. It outlived a server restart, so answer in the terminal itself.",
      partial: "Part of the answer reached the dialog before it was interrupted, so where it stands is no longer known from here. Finish it in the terminal.",
    },
  },
};
