export const missingDirEn = {
  question: "{path} does not exist. Create it?",
  create: "Create and open",
  createGit: "Create, git init and open",
  refuse: "Cancel",
  remember: "Do the same next time, without asking (change it in Settings → Sessions and background tasks)",
  notice: {
    ask: "This folder does not exist. Press start to choose whether to create it.",
    create: "This folder does not exist. Starting creates it.",
    "create-git": "This folder does not exist. Starting creates it and runs git init.",
    refuse: "This folder does not exist, so nothing can be started in it. Settings → Sessions and background tasks can let it be created.",
  },
  problem: {
    "not-absolute": "The folder must be an absolute path, or start with ~/.",
    mkdir: "Could not create the folder: {detail}",
    "git-init": "The folder was created, but git init failed: {detail}. Press start again to open it as it is.",
    request: "Could not create the folder. The server did not answer as expected: {detail}",
  },
  setting: {
    title: "When the folder does not exist",
    hint: "what the launch form does when you start something in a folder that is not there yet.",
    modes: {
      ask: "Ask each time (default)",
      create: "Create it and open",
      "create-git": "Create it, run git init and open",
      refuse: "Do not start",
    },
  },
};
