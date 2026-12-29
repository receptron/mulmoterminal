export const rosterStatusZhTW = {
  attention: {
    working: "執行中",
    blocked: "等待輸入",
    done: "完成",
    idle: "閒置",
    background: "背景執行中",
  },
  /** A session that reads as running and has gone quiet (#4387). */
  quiet: "已有 {minutes} 分鐘以上沒有任何回報。可能卡住了，也可能在等待建置之類的長時間工作。",
  /** How hard a working roster row is working (#4387). */
  burner: {
    simmer: "小火：只剩背景工作在執行",
    cook: "中火：代理程式正在工作",
    burn: "大火：多個代理程式同時工作，或 CPU 持續偏高",
    withAgents: "{level}（最近一分鐘活躍的代理程式：{count}）",
  },
  /** One burner per project above the roster (#4387). */
  stove: {
    label: "專案",
    needsYou: "等待你的輸入",
    waiting: "{count} 個等待你的輸入",
    sessions: "{count} 個工作階段",
  },
};
