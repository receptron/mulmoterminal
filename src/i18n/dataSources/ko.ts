// 설정의 데이터 소스 섹션(#3985). 메인 번들을 파일 줄 수 제한 안에 두기 위해 언어별로 나누고, 각 번들이 `settings`에 펼친다.
export const dataSourcesKo = {
  dataSources: {
    intro:
      "에이전트가 분석에 가져올 외부 데이터의 API 키입니다. 키는 이 컴퓨터에 저장되며 다시 표시되지 않습니다. 이 키로 가져오는 기능은 이후 버전에 추가되며, 지금 미리 저장해 둘 수 있습니다.",
    sources: { estat: "e-Stat(일본 정부 통계)" },
    origin: { env: "환경 변수 {env}로 설정됨", settings: "여기에 저장됨", none: "설정 안 됨", unknown: "상태를 알 수 없음" },
    getKey: "키 받기",
    keyLabel: "{name} API 키",
    placeholder: "키 붙여넣기",
    placeholderReplace: "바꾸려면 새 키를 붙여넣기",
    save: "저장",
    retry: "다시 시도",
    remove: "삭제",
    confirmRemove: "{name}의 저장된 키를 삭제할까요?",
    envWins: "서버 환경에 {env}가 설정되어 있어 여기에 저장한 키 대신 사용됩니다.",
    storage: "키는 config.json과 별도로 ~/.mulmoterminal/data-source-keys.json에 내 계정만 읽을 수 있게 저장됩니다. Windows에서는 이 보호가 적용되지 않습니다.",
  },
};
