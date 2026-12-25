export const missingDirKo = {
  question: "{path} 폴더가 없습니다. 만들까요?",
  create: "만들고 열기",
  createGit: "만들고 git init 후 열기",
  refuse: "취소",
  remember: "다음부터 묻지 않고 똑같이 하기 (설정의 '세션과 백그라운드 작업'에서 변경)",
  notice: {
    ask: "이 폴더가 없습니다. 시작 버튼을 누르면 만들지 선택할 수 있습니다.",
    create: "이 폴더가 없습니다. 시작하면 만듭니다.",
    "create-git": "이 폴더가 없습니다. 시작하면 만들고 git init도 실행합니다.",
    refuse: "이 폴더가 없으므로 여기서 시작할 수 없습니다. 설정에서 만들도록 바꿀 수 있습니다.",
  },
  problem: {
    "not-absolute": "폴더는 절대 경로이거나 ~/로 시작해야 합니다.",
    mkdir: "폴더를 만들지 못했습니다: {detail}",
    "git-init": "폴더는 만들었지만 git init에 실패했습니다: {detail}. 다시 시작하면 그대로 엽니다.",
    request: "폴더를 만들지 못했습니다. 서버의 응답이 예상과 다릅니다: {detail}",
  },
  setting: {
    title: "폴더가 없을 때",
    hint: "아직 없는 폴더에서 시작하려 할 때 시작 폼이 하는 동작입니다.",
    modes: {
      ask: "매번 묻기(기본값)",
      create: "만들고 열기",
      "create-git": "만들고 git init 후 열기",
      refuse: "시작하지 않기",
    },
  },
};
