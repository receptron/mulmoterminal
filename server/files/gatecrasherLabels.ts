// The words on the gatecrasher policy Preview, in the languages the rendered documents already speak
// (renderedTabTools.ts). A document cannot ask the app which language is on, so the request's
// Accept-Language picks, as it does for the tab toolbar.
import { TAB_TOOL_LANGUAGES, type TabToolLanguage } from "./renderedTabTools.js";

export interface GatecrasherLabels {
  title: string;
  problems: string;
  errors: string;
  warnings: string;
  noIssues: string;
  matrix: string;
  incomplete: string;
  legend: string;
  undecided: string;
  noUndecided: string;
  whyOpen: string;
  recommended: string;
  settle: string;
  missing: (file: string) => string;
  unreadable: (file: string) => string;
  invalidJson: (file: string) => string;
}

const EN: GatecrasherLabels = {
  title: "Access policy",
  problems: "Documents",
  errors: "Errors",
  warnings: "Warnings",
  noIssues: "No errors or warnings.",
  matrix: "Who can do what",
  incomplete: "The table needs model.json, surface.json and policy.json in this folder, each valid.",
  legend: "allow = allowed, deny = denied by a rule, deny* = denied by the role's default, if = conditional, ? = undecided, · = no rule and no default",
  undecided: "Undecided cells",
  noUndecided: "Every cell is decided.",
  whyOpen: "Why it is open",
  recommended: "Recommended",
  settle: "To settle them, run /gatecrasher:init in a Claude Code cell with the gatecrasher plugin installed.",
  missing: (file) => `${file} is not in this folder.`,
  unreadable: (file) => `${file} could not be read.`,
  invalidJson: (file) => `${file} is not valid JSON.`,
};

const JA: GatecrasherLabels = {
  title: "アクセス方針",
  problems: "文書",
  errors: "エラー",
  warnings: "警告",
  noIssues: "エラーも警告もありません。",
  matrix: "誰が何をしてよいか",
  incomplete: "表を出すには、このフォルダの model.json、surface.json、policy.json がすべて正しい形で揃っている必要があります。",
  legend: "allow = 許可、deny = 規則で拒否、deny* = 役割の既定で拒否、if = 条件つき、? = 未定、· = 規則も既定もない",
  undecided: "未定のセル",
  noUndecided: "すべてのセルが決まっています。",
  whyOpen: "未定の理由",
  recommended: "推奨",
  settle: "決めるには、gatecrasher プラグインを入れた Claude Code のセルで /gatecrasher:init を実行してください。",
  missing: (file) => `このフォルダに ${file} がありません。`,
  unreadable: (file) => `${file} を読めませんでした。`,
  invalidJson: (file) => `${file} は正しい JSON ではありません。`,
};

const KO: GatecrasherLabels = {
  title: "접근 정책",
  problems: "문서",
  errors: "오류",
  warnings: "경고",
  noIssues: "오류도 경고도 없습니다.",
  matrix: "누가 무엇을 할 수 있는가",
  incomplete: "표를 보려면 이 폴더의 model.json, surface.json, policy.json이 모두 올바른 형식으로 있어야 합니다.",
  legend: "allow = 허용, deny = 규칙으로 거부, deny* = 역할 기본값으로 거부, if = 조건부, ? = 미정, · = 규칙도 기본값도 없음",
  undecided: "미정인 셀",
  noUndecided: "모든 셀이 정해져 있습니다.",
  whyOpen: "미정인 이유",
  recommended: "권장",
  settle: "정하려면 gatecrasher 플러그인을 설치한 Claude Code 셀에서 /gatecrasher:init 을 실행하세요.",
  missing: (file) => `이 폴더에 ${file} 이(가) 없습니다.`,
  unreadable: (file) => `${file} 을(를) 읽을 수 없습니다.`,
  invalidJson: (file) => `${file} 은(는) 올바른 JSON이 아닙니다.`,
};

const ZH_CN: GatecrasherLabels = {
  title: "访问策略",
  problems: "文档",
  errors: "错误",
  warnings: "警告",
  noIssues: "没有错误或警告。",
  matrix: "谁可以做什么",
  incomplete: "要显示表格，此文件夹中的 model.json、surface.json 和 policy.json 必须齐全且格式正确。",
  legend: "allow = 允许，deny = 被规则拒绝，deny* = 被角色默认值拒绝，if = 有条件，? = 未定，· = 既无规则也无默认值",
  undecided: "未定的单元格",
  noUndecided: "所有单元格都已确定。",
  whyOpen: "未定的原因",
  recommended: "建议",
  settle: "要确定它们，请在安装了 gatecrasher 插件的 Claude Code 单元格中运行 /gatecrasher:init。",
  missing: (file) => `此文件夹中没有 ${file}。`,
  unreadable: (file) => `无法读取 ${file}。`,
  invalidJson: (file) => `${file} 不是有效的 JSON。`,
};

const ZH_TW: GatecrasherLabels = {
  title: "存取政策",
  problems: "文件",
  errors: "錯誤",
  warnings: "警告",
  noIssues: "沒有錯誤或警告。",
  matrix: "誰可以做什麼",
  incomplete: "要顯示表格，此資料夾中的 model.json、surface.json 和 policy.json 必須齊全且格式正確。",
  legend: "allow = 允許，deny = 被規則拒絕，deny* = 被角色預設值拒絕，if = 有條件，? = 未定，· = 既無規則也無預設值",
  undecided: "未定的儲存格",
  noUndecided: "所有儲存格都已確定。",
  whyOpen: "未定的原因",
  recommended: "建議",
  settle: "要確定它們，請在安裝了 gatecrasher 外掛的 Claude Code 儲存格中執行 /gatecrasher:init。",
  missing: (file) => `此資料夾中沒有 ${file}。`,
  unreadable: (file) => `無法讀取 ${file}。`,
  invalidJson: (file) => `${file} 不是有效的 JSON。`,
};

const LABELS: Record<TabToolLanguage, GatecrasherLabels> = { en: EN, ja: JA, ko: KO, "zh-CN": ZH_CN, "zh-TW": ZH_TW };

const isLanguage = (value: unknown): value is TabToolLanguage => TAB_TOOL_LANGUAGES.some((language) => language === value);

/** The labels in `language` when it is one of ours, else English. */
export const gatecrasherLabelsFor = (language: unknown): GatecrasherLabels => LABELS[isLanguage(language) ? language : "en"];
