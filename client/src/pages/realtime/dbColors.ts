// 여러 DB 비교 차트에서 DB마다 고정으로 쓰는 색.
// wait class 색(waitClasses.ts의 colorFor)과 겹치지 않는 색 계열을 골랐다.
// 배정 기준은 "등록된 전체 DB를 ID 순으로 정렬했을 때의 순번" — 체크박스를 켜고 끄거나
// 새로고침해도 같은 DB는 항상 같은 색이 나온다 (DB를 새로 등록해도 ID가 뒤로 붙으므로 기존 DB 색은 유지).
const DB_PALETTE = [
  '#2563eb', // blue
  '#dc2626', // red
  '#16a34a', // green
  '#d97706', // amber
  '#7c3aed', // violet
  '#0891b2', // cyan
  '#db2777', // pink
  '#65a30d', // lime
  '#ea580c', // orange
  '#475569', // slate
] as const;

export interface DbStyle {
  color: string;
  // 팔레트를 한 바퀴 넘긴 DB(11번째~)는 같은 색이 다시 나오므로 점선으로 구분한다.
  dash: number[];
}

function compareIds(a: string, b: string): number {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return a.localeCompare(b);
}

// allIds: 등록된 전체 DB ID 목록(선택 여부와 무관). 반환값은 ID → 스타일.
export function assignDbStyles(allIds: string[]): Map<string, DbStyle> {
  const sorted = [...new Set(allIds)].sort(compareIds);
  const styles = new Map<string, DbStyle>();
  sorted.forEach((id, index) => {
    const cycle = Math.floor(index / DB_PALETTE.length);
    styles.set(id, {
      color: DB_PALETTE[index % DB_PALETTE.length],
      dash: cycle === 0 ? [] : cycle === 1 ? [6, 4] : [2, 3],
    });
  });
  return styles;
}

export const FALLBACK_DB_STYLE: DbStyle = { color: '#9ca3af', dash: [] };
