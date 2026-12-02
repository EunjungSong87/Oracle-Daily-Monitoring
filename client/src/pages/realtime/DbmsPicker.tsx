import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { DbmsRow } from '../../shared/lib/types';
import { FALLBACK_DB_STYLE, type DbStyle } from './dbColors';

// 실시간 모니터링에서 비교할 DB를 고르는 멀티 체크박스.
// 등록된 DB가 적으면(INLINE_LIMIT 이하) 툴바에 다 펼쳐 보여주고, 많으면 버튼 하나로 접어 두고
// 누르면 검색 필터 + 스크롤 목록 패널을 띄운다.
const INLINE_LIMIT = 8;

interface Props {
  rows: DbmsRow[];
  selectedIds: string[];
  styles: Map<string, DbStyle>;
  errors: Record<string, string>;
  onToggle: (id: string, checked: boolean) => void;
}

function rowLabel(row: DbmsRow): string {
  return `${row.DBNAME} (${row.IP}:${String(row.PORT)}/${row.SID})`;
}

function PickerItem({
  row,
  checked,
  style,
  error,
  onToggle,
}: {
  row: DbmsRow;
  checked: boolean;
  style: DbStyle;
  error: string | undefined;
  onToggle: (id: string, checked: boolean) => void;
}): ReactElement {
  const id = String(row.ID);
  return (
    <label className={`rt-db-item${checked ? ' checked' : ''}${checked && error ? ' error' : ''}`} title={checked && error ? `조회 실패: ${error}` : rowLabel(row)}>
      <input type="checkbox" checked={checked} onChange={(e) => onToggle(id, e.target.checked)} />
      <span className="legend-swatch" style={{ backgroundColor: style.color }} />
      <span className="rt-db-name">{row.DBNAME}</span>
      {checked && error && <span className="rt-db-err">!</span>}
    </label>
  );
}

export function DbmsPicker({ rows, selectedIds, styles, errors, onToggle }: Props): ReactElement {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const selected = new Set(selectedIds);

  // 접힌 목록 패널은 바깥을 누르면 닫는다.
  useEffect(() => {
    if (!open) return;
    function onDown(event: MouseEvent): void {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (rows.length === 0) return <span className="rt-db-empty">등록된 DBMS가 없습니다</span>;

  const item = (row: DbmsRow): ReactElement => (
    <PickerItem
      key={String(row.ID)}
      row={row}
      checked={selected.has(String(row.ID))}
      style={styles.get(String(row.ID)) ?? FALLBACK_DB_STYLE}
      error={errors[String(row.ID)]}
      onToggle={onToggle}
    />
  );

  if (rows.length <= INLINE_LIMIT) {
    return (
      <div className="rt-db-inline" role="group" aria-label="비교할 DBMS">
        {rows.map(item)}
      </div>
    );
  }

  const keyword = filter.trim().toLowerCase();
  const visible = keyword ? rows.filter((row) => rowLabel(row).toLowerCase().includes(keyword)) : rows;
  // 선택된 DB를 위로 모아 보여준다 (긴 목록에서 지금 뭘 골랐는지 바로 보이게).
  const ordered = [...visible.filter((row) => selected.has(String(row.ID))), ...visible.filter((row) => !selected.has(String(row.ID)))];
  const failed = selectedIds.filter((id) => errors[id]).length;

  return (
    <div className="rt-db-dropdown" ref={wrapRef}>
      <button type="button" className="btn-secondary" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        DBMS 선택 ({selectedIds.length}/{rows.length}){failed > 0 && <span className="rt-db-err">!</span>} ▾
      </button>
      {open && (
        <div className="rt-db-panel">
          <input
            type="search"
            placeholder="DB명 / IP / SID 검색"
            value={filter}
            autoFocus
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className="rt-db-list">
            {ordered.map(item)}
            {ordered.length === 0 && <p className="rt-side-empty">검색 결과가 없습니다.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
