export const rosterStatusKo = {
  attention: {
    working: "실행 중",
    blocked: "입력 대기",
    done: "완료",
    idle: "대기",
    background: "백그라운드 실행 중",
  },
  /** A session that reads as running and has gone quiet (#4387). */
  quiet: "{minutes}분 이상 아무 보고가 없습니다. 멈췄거나, 빌드처럼 오래 걸리는 작업을 기다리는 중일 수 있습니다.",
  /** How hard a working roster row is working (#4387). */
  burner: {
    simmer: "약한 불: 백그라운드 작업만 남아 있습니다",
    cook: "중간 불: 에이전트가 작업 중입니다",
    burn: "센 불: 여러 에이전트가 동시에 작업 중이거나 CPU 사용량이 한동안 높습니다",
    withAgents: "{level} (최근 1분간 활동한 에이전트: {count})",
  },
  /** One burner per project above the roster (#4387). */
  stove: {
    label: "프로젝트",
    needsYou: "입력 대기",
    waiting: "입력 대기 {count}",
    sessions: "세션 {count}개",
  },
};
