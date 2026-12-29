export const rosterStatusZhCN = {
  attention: {
    working: "运行中",
    blocked: "等待输入",
    done: "完成",
    idle: "空闲",
    background: "后台运行中",
  },
  /** A session that reads as running and has gone quiet (#4387). */
  quiet: "已有 {minutes} 分钟以上没有任何报告。可能卡住了，也可能在等待构建之类的长时间任务。",
  /** How hard a working roster row is working (#4387). */
  burner: {
    simmer: "小火：只剩后台任务在运行",
    cook: "中火：智能体正在工作",
    burn: "大火：多个智能体同时工作，或 CPU 持续偏高",
    withAgents: "{level}（最近一分钟活跃的智能体：{count}）",
  },
  /** One burner per project above the roster (#4387). */
  stove: {
    label: "项目",
    needsYou: "等待你的输入",
    waiting: "{count} 个等待你的输入",
    sessions: "{count} 个会话",
  },
};
