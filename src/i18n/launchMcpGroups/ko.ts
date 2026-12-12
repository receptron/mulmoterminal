export const launchMcpGroupsKo = {
  mcpGroupsTitle: "이 폴더에서 쓸 GUI 도구",
  mcpGroupsOrder: "위쪽일수록 영향이 작음",
  mcpGroupsAll: "모두 자동으로 사용할 수 있습니다({groups}). 워크스페이스에서는 폴더별 등록이 필요 없습니다.",
  mcpGroupAlwaysOn: "항상 켜짐",
  mcpGroupBrep: "3D 솔리드(presentBrep)도 허용",
  mcpGroupBrepHint: "에이전트가 작성한 JavaScript를 MulmoTerminal 서버 안에서 격리 없이 실행합니다. 신뢰하는 폴더에서만.",
  mcpGroupBrepIncluded:
    "켜면 3D 솔리드(presentBrep)도 사용할 수 있습니다. 에이전트가 작성한 JavaScript를 MulmoTerminal 서버 안에서 격리 없이 실행하므로 신뢰하는 폴더에서만.",
  mcpGroups: {
    render: { title: "표시", hint: "차트, 표, 문서, 3D 모델 등을 캔버스에 표시합니다." },
    data: { title: "워크스페이스 데이터", hint: "컬렉션과 장부를 읽고 쓰며, 공유 앱을 공개합니다. 데이터를 관리하는 폴더에서." },
    media: { title: "이미지·동영상·오디오 생성", hint: "유료 생성 API를 호출할 수 있으며 결과 파일을 저장합니다. 작품을 만드는 폴더에서." },
    external: { title: "외부 서비스", hint: "Google, X, 공공 통계 등 외부 계정과 API에 닿습니다. 그것을 쓰는 폴더에서만." },
    plugins: { title: "설치한 플러그인", hint: "직접 설치한 플러그인의 도구입니다. 무엇을 할지는 플러그인에 달려 있습니다. 그것을 쓰는 폴더에서만." },
  },
};
