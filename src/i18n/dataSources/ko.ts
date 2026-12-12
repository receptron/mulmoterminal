// 설정의 데이터 소스 섹션(#3985). 메인 번들을 파일 줄 수 제한 안에 두기 위해 언어별로 나누고, 각 번들이 `settings`에 펼친다.
export const dataSourcesKo = {
  dataSources: {
    intro:
      "에이전트가 분석에 가져오는 외부 데이터의 API 키입니다. 에이전트가 제공처를 검색하고, 고른 표를 CSV로 가져와 출처와 함께 스프레드시트로 보여 줍니다. 키는 이 컴퓨터에 저장되며 다시 표시되지 않습니다.",
    sources: {
      estat: "e-Stat(일본 정부 통계)",
      edinet: "EDINET(일본 기업의 유가증권보고서)",
      gbiz: "gBizINFO(일본 법인의 보조금·조달·특허 정보)",
      houjin: "법인번호(일본 국세청. 법인의 등기상 이름·소재지와 변경 이력)",
      fred: "FRED(미국 경제 시계열)",
      sec: "SEC EDGAR(미국 기업의 재무 수치)",
    },
    origin: { env: "환경 변수 {env}로 설정됨", settings: "여기에 저장됨", none: "설정 안 됨", unknown: "상태를 알 수 없음" },
    getKey: "키 받기",
    aboutContact: "연락처가 필요한 이유",
    contactLabel: "{name} 연락처 이메일",
    contactPlaceholder: "이메일 주소 입력",
    contactPlaceholderReplace: "바꾸려면 새 이메일 주소 입력",
    contactNote: "SEC EDGAR는 키가 필요 없지만, 자동으로 가져오는 클라이언트에 연락처를 밝히도록 요구합니다. 이 이메일 주소는 요청할 때마다 SEC로 전송됩니다.",
    keyLabel: "{name} API 키",
    placeholder: "키 붙여넣기",
    placeholderReplace: "바꾸려면 새 키를 붙여넣기",
    save: "저장",
    retry: "다시 시도",
    askSkill: "데이터 찾기",
    askSkillHint:
      "원하는 데이터를 묻고, 제공처를 검색하고, 고른 표를 스프레드시트로 보여 주는 에이전트를 시작합니다. 표를 고르기 전에는 아무것도 가져오지 않습니다.",
    remove: "삭제",
    confirmRemove: "{name}의 저장된 키를 삭제할까요?",
    envWins: "서버 환경에 {env}가 설정되어 있어 여기에 저장한 키 대신 사용됩니다.",
    storage: "키는 config.json과 별도로 ~/.mulmoterminal/data-source-keys.json에 내 계정만 읽을 수 있게 저장됩니다. Windows에서는 이 보호가 적용되지 않습니다.",
  },
};
