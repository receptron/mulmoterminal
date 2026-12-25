export const missingDirZhCN = {
  question: "{path} 不存在。要创建吗？",
  create: "创建并打开",
  createGit: "创建、git init 并打开",
  refuse: "取消",
  remember: "以后不再询问，照此处理（可在设置中更改）",
  notice: {
    ask: "此文件夹不存在。按启动按钮可选择是否创建。",
    create: "此文件夹不存在。启动时会创建。",
    "create-git": "此文件夹不存在。启动时会创建并运行 git init。",
    refuse: "此文件夹不存在，无法在此启动。可在设置中改为自动创建。",
  },
  problem: {
    "not-absolute": "文件夹必须是绝对路径，或以 ~/ 开头。",
    mkdir: "无法创建文件夹：{detail}",
    "git-init": "文件夹已创建，但 git init 失败：{detail}。再次启动会直接打开它。",
    request: "无法创建文件夹。服务器的回应不符合预期：{detail}",
  },
  setting: {
    title: "文件夹不存在时",
    hint: "在尚不存在的文件夹中启动时，启动表单的处理方式。",
    modes: {
      ask: "每次询问（默认）",
      create: "创建并打开",
      "create-git": "创建、git init 并打开",
      refuse: "不启动",
    },
  },
};
