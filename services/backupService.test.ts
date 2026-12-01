import { describe, expect, it } from 'vitest';
import { BACKUP_TASK_ID, buildBackupTask, evaluateBackups } from './backupService';
import type { BackupHistoryRow, BackupTypeSummary } from '../models/backupModel';

const NOW = new Date(2026, 11, 1, 12, 0); // 2026-12-01 12:00 (로컬)
const config = { retentionDays: 365, alertHours: 48 };

// now로부터 hoursAgo 시간 전에 시작해 1시간 걸린 작업
const job = (backupType: string, hoursAgo: number, status = 'COMPLETED'): BackupHistoryRow => {
  const start = new Date(NOW.getTime() - hoursAgo * 3600_000);
  return { backupType, status, startTime: start, endTime: new Date(start.getTime() + 3600_000), durationSec: 3600, inputGb: 100, outputGb: 20 };
};

const summary = (backupType: string, last: BackupHistoryRow, lastSuccess: BackupHistoryRow | null, failed7d = 0): BackupTypeSummary => ({
  backupType,
  last,
  lastSuccess,
  failed7d,
});

describe('evaluateBackups — 마지막 성공 백업으로부터 경과 시간', () => {
  it('종료 시각 기준으로 경과 시간을 재고, alertHours 이내면 정상', () => {
    const ok = job('DB INCR', 25); // 25시간 전 시작 → 24시간 전 종료
    const [item] = evaluateBackups([summary('DB INCR', ok, ok)], config, NOW);
    expect(item).toMatchObject({ backupType: 'DB INCR', hoursSinceSuccess: 24, delayed: false, lastSuccessAt: '2026-11-30 12:00', lastDurationSec: 3600 });
  });

  it('alertHours를 넘으면 지연 (경계값: 같으면 아직 정상)', () => {
    const atLimit = job('DB FULL', 49); // 48시간 전 종료
    const over = job('ARCHIVELOG', 49.5); // 48.5시간 전 종료
    const items = evaluateBackups([summary('DB FULL', atLimit, atLimit), summary('ARCHIVELOG', over, over)], config, NOW);
    expect(items.map((i) => [i.backupType, i.hoursSinceSuccess, i.delayed])).toEqual([
      ['ARCHIVELOG', 48.5, true],
      ['DB FULL', 48, false],
    ]);
  });

  it('최근 작업이 실패해도 마지막 성공이 기준 안이면 지연 아님 (상태는 실패로 표시)', () => {
    const [item] = evaluateBackups([summary('DB INCR', job('DB INCR', 2, 'FAILED'), job('DB INCR', 20), 1)], config, NOW);
    expect(item).toMatchObject({ lastStatus: 'FAILED', hoursSinceSuccess: 19, delayed: false, failed7d: 1 });
  });

  it('성공 기록이 없으면 지연, 맨 앞으로 정렬', () => {
    const fresh = job('CONTROLFILE', 1);
    const items = evaluateBackups(
      [summary('CONTROLFILE', fresh, fresh), summary('DB FULL', job('DB FULL', 3, 'FAILED'), null), summary('ARCHIVELOG', job('ARCHIVELOG', 80), job('ARCHIVELOG', 80))],
      config,
      NOW
    );
    expect(items.map((i) => [i.backupType, i.delayed, i.hoursSinceSuccess])).toEqual([
      ['DB FULL', true, null],
      ['ARCHIVELOG', true, 79],
      ['CONTROLFILE', false, 0],
    ]);
  });

  it('COMPLETED WITH WARNINGS도 성공으로 친다 (모델이 lastSuccess로 넘김)', () => {
    const warn = job('DB FULL', 10, 'COMPLETED WITH WARNINGS');
    expect(evaluateBackups([summary('DB FULL', warn, warn)], config, NOW)[0].delayed).toBe(false);
  });
});

describe('buildBackupTask — 지연 종류만 이슈 티켓 칸에 경고', () => {
  it('지연이면 BK:<종류> 칸에 _alerts, 기준의 2배 초과/성공 없음은 ERROR, 나머지는 WARN', () => {
    const items = evaluateBackups(
      [
        summary('DB INCR', job('DB INCR', 10), job('DB INCR', 10)),
        summary('ARCHIVELOG', job('ARCHIVELOG', 60), job('ARCHIVELOG', 60)),
        summary('DB FULL', job('DB FULL', 120), job('DB FULL', 120)),
        summary('CONTROLFILE', job('CONTROLFILE', 1, 'FAILED'), null),
      ],
      config,
      NOW
    );
    const task = buildBackupTask(items, config);
    expect(task.task_id).toBe(BACKUP_TASK_ID);
    expect(task.task_name).toBe('백업 지연 점검');
    const alerts = Object.fromEntries(task.rows.map((row: Record<string, any>) => [row.BACKUP_TYPE, row._alerts]));
    expect(alerts['DB INCR']).toBeUndefined();
    expect(alerts.ARCHIVELOG).toEqual({ 'BK:ARCHIVELOG': { level: 'WARN', message: expect.stringContaining('59시간 경과, 기준 48시간') } });
    expect(alerts['DB FULL']['BK:DB FULL'].level).toBe('ERROR');
    expect(alerts.CONTROLFILE).toEqual({ 'BK:CONTROLFILE': { level: 'ERROR', message: 'RMAN CONTROLFILE 백업 성공 기록 없음 (최근 상태 FAILED)' } });
  });
});
