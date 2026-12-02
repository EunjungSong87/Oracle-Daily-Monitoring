import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as model from './dbmsModel';

// 임계치 ID 재정렬: 추가/수정/삭제 때마다 같은 트랜잭션에서 monitoring_thresholds.id를 1..N(기존 순서 유지)으로 다시 매긴다.
// 실제 Oracle 대신, 이 모듈이 보내는 SQL만 해석하는 메모리 테이블로 검증한다.

interface Row {
  rowid: number;
  id: number;
  task_id: number;
  column_name: string;
  condition_type: string;
  operator: string;
  threshold: string;
  clevel: string;
  message: string | null;
  is_active: string;
}

let table: Row[] = [];
let committed: Row[] = [];
let log: string[] = [];
let failOn: RegExp | null = null;
let nextRowid = 1;

// 한 행씩 바꾸며 PK 중복이 생기면 바로 실패시킨다 (Oracle보다 엄격 — 문장 중간 상태도 검사).
function setIdsOneByOne(rows: Row[], newIdOf: (row: Row) => number): void {
  for (const row of rows) {
    const next = newIdOf(row);
    if (table.some((other) => other !== row && other.id === next)) throw new Error(`ORA-00001: unique constraint violated (id=${next})`);
    row.id = next;
  }
}

function matchesExpected(row: Row, binds: Record<string, any>): boolean {
  return (
    String(row.task_id) === String(binds.exp_task_id) &&
    row.column_name === binds.exp_column_name &&
    row.condition_type === binds.exp_condition_type &&
    row.operator === binds.exp_operator &&
    row.threshold === binds.exp_threshold &&
    row.clevel === binds.exp_clevel
  );
}

const connection = {
  async execute(sql: string, binds: Record<string, any> = {}) {
    const text = sql.replace(/\s+/g, ' ').trim();
    log.push(text.split(' ').slice(0, 2).join(' ').toUpperCase());
    if (failOn?.test(text)) throw new Error('ORA-03113: end-of-file on communication channel');

    if (/^LOCK TABLE/i.test(text)) return {};
    if (/^SELECT COUNT\(\*\), MIN\(id\)/i.test(text)) {
      const ids = table.map((row) => row.id);
      return { rows: [[ids.length, ids.length ? Math.min(...ids) : null, ids.length ? Math.max(...ids) : null, ids.length ? Math.max(...ids.map(Math.abs)) : 0]] };
    }
    if (/^MERGE INTO/i.test(text)) {
      const order = [...table].sort((a, b) => a.id - b.id);
      const newIdOf = new Map(order.map((row, index) => [row, index + 1]));
      // 행 처리 순서를 일부러 뒤집어 "앞 번호가 아직 비지 않은" 최악의 순서로 돌린다.
      setIdsOneByOne([...table].reverse(), (row) => newIdOf.get(row)! - binds.offset);
      return { rowsAffected: table.length };
    }
    if (/^UPDATE system\.monitoring_thresholds SET id = id \+ :offset/i.test(text)) {
      setIdsOneByOne([...table].reverse(), (row) => row.id + binds.offset);
      return { rowsAffected: table.length };
    }
    if (/^select nvl\(max\(id\),0\)\+1/i.test(text)) return { rows: [[table.length ? Math.max(...table.map((row) => row.id)) + 1 : 1]] };
    if (/^insert into/i.test(text)) {
      if (table.some((row) => row.id === binds.id)) throw new Error('ORA-00001');
      table.push({ rowid: nextRowid++, id: binds.id, task_id: Number(binds.task_id), column_name: binds.column_name, condition_type: binds.condition_type, operator: binds.operator, threshold: binds.threshold, clevel: binds.clevel, message: binds.message ?? null, is_active: binds.is_active });
      return { rowsAffected: 1 };
    }
    if (/^update system\.monitoring_thresholds set task_id/i.test(text)) {
      const row = table.find((r) => r.id === Number(binds.id) && matchesExpected(r, binds));
      if (!row) return { rowsAffected: 0 };
      Object.assign(row, { task_id: Number(binds.task_id), column_name: binds.column_name, condition_type: binds.condition_type, operator: binds.operator, threshold: binds.threshold, clevel: binds.clevel, message: binds.message, is_active: binds.is_active });
      return { rowsAffected: 1 };
    }
    if (/^delete from/i.test(text)) {
      const before = table.length;
      table = table.filter((r) => !(r.id === Number(binds.id) && matchesExpected(r, binds)));
      return { rowsAffected: before - table.length };
    }
    throw new Error(`테스트가 모르는 SQL: ${text}`);
  },
  async commit() {
    log.push('COMMIT');
    committed = table.map((row) => ({ ...row }));
  },
  async rollback() {
    log.push('ROLLBACK');
    table = committed.map((row) => ({ ...row }));
  },
  async close() {
    log.push('CLOSE');
  },
};

// vi.mock은 import보다 먼저 실행되도록 끌어올려지므로, 팩토리 안에서는 호출 시점에 connection을 읽는다.
vi.mock('../db', () => ({ initializeDB: async () => ({ getConnection: async () => connection }) }));

function seed(ids: number[], taskIds: number[] = ids.map(() => 7)): void {
  table = ids.map((id, index) => ({
    rowid: nextRowid++,
    id,
    task_id: taskIds[index],
    column_name: `COL${id}`,
    condition_type: 'NUMERIC',
    operator: '>',
    threshold: String(id * 10),
    clevel: 'WARN',
    message: null,
    is_active: 'Y',
  }));
  committed = table.map((row) => ({ ...row }));
}

const expectedOf = (row: Row) => ({ task_id: row.task_id, column_name: row.column_name, condition_type: row.condition_type, operator: row.operator, threshold: row.threshold, clevel: row.clevel });
const byId = () => [...table].sort((a, b) => a.id - b.id);

beforeEach(() => {
  log = [];
  failOn = null;
});

describe('renumberThresholds', () => {
  it('빈틈 있는 id를 기존 순서대로 1..N으로 (중간에 PK 충돌 없이)', async () => {
    seed([3, 10, 4, 25]);
    const changed = await model.renumberThresholds(connection as any);
    expect(changed).toBe(4);
    expect(byId().map((row) => [row.id, row.column_name])).toEqual([
      [1, 'COL3'],
      [2, 'COL4'],
      [3, 'COL10'],
      [4, 'COL25'],
    ]);
  });

  it('이미 1..N이면 UPDATE를 하지 않는다', async () => {
    seed([1, 2, 3]);
    expect(await model.renumberThresholds(connection as any)).toBe(0);
    expect(log.filter((entry) => /MERGE|UPDATE/.test(entry))).toEqual([]);
  });

  it('음수·0 id가 섞여 있어도 충돌 없이 1..N', async () => {
    seed([-5, 0, 2, 5]);
    await model.renumberThresholds(connection as any);
    expect(byId().map((row) => row.column_name)).toEqual(['COL-5', 'COL0', 'COL2', 'COL5']);
    expect(byId().map((row) => row.id)).toEqual([1, 2, 3, 4]);
  });

  it('task_id(예약값 0/-100/-101 포함)는 건드리지 않는다', async () => {
    seed([2, 9, 40, 41], [0, -100, -101, 5]);
    await model.renumberThresholds(connection as any);
    expect(byId().map((row) => row.task_id)).toEqual([0, -100, -101, 5]);
  });
});

describe('임계치 추가/수정/삭제 — 한 트랜잭션에서 재정렬', () => {
  it('삭제하면 뒤 번호가 당겨지고, 잠금 → 삭제 → 재정렬 → 커밋 순서', async () => {
    seed([1, 2, 3, 4]);
    const target = table.find((row) => row.id === 2)!;
    expect(await model.deleteThreshold(2, expectedOf(target))).toBe(1);
    expect(byId().map((row) => [row.id, row.column_name])).toEqual([
      [1, 'COL1'],
      [2, 'COL3'],
      [3, 'COL4'],
    ]);
    expect(log[0]).toBe('LOCK TABLE');
    expect(log.indexOf('DELETE FROM')).toBeLessThan(log.indexOf('MERGE INTO'));
    expect(log.slice(-2)).toEqual(['COMMIT', 'CLOSE']);
    expect(committed.map((row) => row.id).sort()).toEqual([1, 2, 3]);
  });

  it('추가는 빈틈을 먼저 메운 뒤 N+1로 들어간다', async () => {
    seed([2, 5]);
    await model.addThreshold({ task_id: 3, column_name: 'NEW', condition_type: 'NUMERIC', operator: '>', threshold: '1', clevel: 'WARN', message: '', is_active: 'Y' });
    expect(byId().map((row) => [row.id, row.column_name])).toEqual([
      [1, 'COL2'],
      [2, 'COL5'],
      [3, 'NEW'],
    ]);
  });

  it('화면에서 본 행과 다르면(그사이 번호가 밀림) 0건 — 다른 규칙을 지우지 않는다', async () => {
    seed([1, 2, 3]);
    const stale = expectedOf(table.find((row) => row.id === 2)!);
    // 다른 사용자가 1번을 지워 COL2가 1번, COL3가 2번이 된 상태
    await model.deleteThreshold(1, expectedOf(table.find((row) => row.id === 1)!));
    log = [];
    expect(await model.deleteThreshold(2, stale)).toBe(0);
    expect(byId().map((row) => row.column_name)).toEqual(['COL2', 'COL3']);
  });

  it('수정도 같은 확인을 거친다', async () => {
    seed([1, 2]);
    const row = table.find((r) => r.id === 2)!;
    const info = { id: 2, task_id: row.task_id, column_name: row.column_name, condition_type: 'NUMERIC', operator: '>=', threshold: '99', clevel: 'CRITICAL', message: 'm', is_active: 'Y' };
    expect(await model.modifyThreshold(info, expectedOf(row))).toBe(1);
    expect(table.find((r) => r.id === 2)).toMatchObject({ operator: '>=', threshold: '99', clevel: 'CRITICAL' });
    expect(await model.modifyThreshold({ ...info, id: 1 }, expectedOf(row))).toBe(0);
  });

  it('재정렬 중 실패하면 삭제까지 전부 롤백', async () => {
    seed([1, 2, 3]);
    failOn = /^UPDATE system\.monitoring_thresholds SET id = id \+ :offset/i;
    await expect(model.deleteThreshold(1, expectedOf(table.find((row) => row.id === 1)!))).rejects.toThrow('ORA-03113');
    expect(log).toContain('ROLLBACK');
    expect(log).not.toContain('COMMIT');
    expect(byId().map((row) => [row.id, row.column_name])).toEqual([
      [1, 'COL1'],
      [2, 'COL2'],
      [3, 'COL3'],
    ]);
  });
});
