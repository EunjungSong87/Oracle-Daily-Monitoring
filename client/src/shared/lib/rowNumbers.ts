// 목록 화면의 "No." 열: 실제 ID(PK) 순서대로 1..N을 매긴다.
// 대상 DB·스크립트 ID는 이력/티켓/진행 중 작업이 참조하므로 PK 자체는 재정렬하지 않고, 화면에서만 빈틈없는 번호를 보여준다.
// 검색·정렬과 무관하게 같은 행은 같은 번호를 갖도록 전체 목록 기준으로 계산한다.
export function rowNumbersById(rows: Record<string, unknown>[] | null | undefined): Map<string, number> {
  const ids = (rows ?? []).map((row) => row.ID).sort((a, b) => Number(a) - Number(b));
  return new Map(ids.map((id, index) => [String(id), index + 1]));
}
