// 공고 검토 상태값 → 화면 표시용 이름·색 (공고 목록과 챗봇 확인 버튼에서 공용)
export const STATUS_LABEL: Record<string, string> = {
  new: "미검토",
  interested: "관심",
  hold: "보류",
  rejected: "거절",
};

export const STATUS_COLOR: Record<string, string> = {
  new: "bg-gray-100 text-gray-700",
  interested: "bg-green-100 text-green-700",
  hold: "bg-yellow-100 text-yellow-700",
  rejected: "bg-red-100 text-red-700",
};
