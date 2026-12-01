import type oracledb from 'oracledb';
import * as backupModel from '../models/backupModel';
import type { BackupConfig, BackupHistoryRow, BackupTypeSummary } from '../models/backupModel';
import { logger } from '../utils/logger';

// Monitoring > 백업 현황: DB별 RMAN 백업 작업 이력과 backup_type별 마지막 성공 / 지연 여부.
// 수집은 예약 일일점검이 같은 대상 DB 커넥션으로 하루 한 번 (dbmsService.getMonResult), 화면은 메타데이터 DB만 읽는다.

// 점검 결과에 "백업 지연 점검" 가상 태스크로 붙여, 실행 이력·리포트·이슈 티켓 흐름을 그대로 쓴다.
// (capacityService.CAPACITY_TASK_ID = -100과 겹치지 않게)
export const BACKUP_TASK_ID = -101;
export const BACKUP_TASK_NAME = '백업 지연 점검';

const HOUR_MS = 60 * 60 * 1000;

export interface BackupStatusItem {
  backupType: string;
  lastStatus: string; // 가장 최근 작업의 상태
  lastStart: string; // 'YYYY-MM-DD HH:MM'
  lastSuccessAt: string | null; // 가장 최근 성공 작업의 종료(없으면 시작) 시각
  hoursSinceSuccess: number | null; // 그로부터 경과 시간 (소수 1자리), 성공 기록이 없으면 null
  delayed: boolean; // alertHours 안에 성공 백업이 없음
  lastDurationSec: number | null; // 가장 최근 성공 작업 기준
  lastOutputGb: number | null;
  failed7d: number;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateTime(date: Date | null | undefined): string | null {
  if (!date) return null;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function isSuccess(status: string): boolean {
  return status === 'COMPLETED' || status === 'COMPLETED WITH WARNINGS';
}

// 지연 판정 (DB 접근 없는 순수 함수): 마지막 성공 백업의 종료 시각(없으면 시작 시각)부터 now까지가 alertHours를 넘으면 지연.
// 성공 기록이 한 번도 없으면(보관 기간 안에서) 지연으로 본다. 정렬: 지연 → 경과 시간 긴 순 → 이름.
function evaluateBackups(summaries: BackupTypeSummary[], config: BackupConfig, now: Date): BackupStatusItem[] {
  const items = summaries.map((summary) => {
    const success = summary.lastSuccess;
    const successAt = success ? (success.endTime ?? success.startTime) : null;
    const hours = successAt ? Math.max(0, Math.round(((now.getTime() - successAt.getTime()) / HOUR_MS) * 10) / 10) : null;
    return {
      backupType: summary.backupType,
      lastStatus: summary.last.status,
      lastStart: formatDateTime(summary.last.startTime) ?? '',
      lastSuccessAt: formatDateTime(successAt),
      hoursSinceSuccess: hours,
      delayed: hours === null || hours > config.alertHours,
      lastDurationSec: success?.durationSec ?? null,
      lastOutputGb: success?.outputGb ?? null,
      failed7d: summary.failed7d,
    };
  });
  return items.sort(
    (a, b) =>
      Number(b.delayed) - Number(a.delayed) ||
      (b.hoursSinceSuccess ?? Infinity) - (a.hoursSinceSuccess ?? Infinity) ||
      a.backupType.localeCompare(b.backupType)
  );
}

function delayLabel(item: BackupStatusItem): string {
  if (item.hoursSinceSuccess === null) return '성공 기록 없음';
  return `${item.lastSuccessAt} (${item.hoursSinceSuccess}시간 경과)`;
}

// 가상 태스크: 지연된 backup_type 칸에 _alerts → 기존 이슈 동기화가 종류마다 티켓을 만들고, 다시 성공하면 자동 해결.
// 성공 기록이 없거나 기준의 2배를 넘기면 ERROR, 그 외 지연은 WARN.
function buildBackupTask(items: BackupStatusItem[], config: BackupConfig): Record<string, any> {
  return {
    task_id: BACKUP_TASK_ID,
    task_name: BACKUP_TASK_NAME,
    columns: ['BACKUP_TYPE', 'LAST_STATUS', 'LAST_SUCCESS', 'HOURS_SINCE'],
    success: true,
    rows: items.map((item) => {
      const key = `BK:${item.backupType}`;
      const row: Record<string, any> = {
        BACKUP_TYPE: item.backupType,
        LAST_STATUS: item.lastStatus,
        LAST_SUCCESS: item.lastSuccessAt ?? '-',
        HOURS_SINCE: item.hoursSinceSuccess ?? '-',
        [key]: delayLabel(item),
      };
      if (item.delayed) {
        const level = item.hoursSinceSuccess === null || item.hoursSinceSuccess > config.alertHours * 2 ? 'ERROR' : 'WARN';
        const message =
          item.hoursSinceSuccess === null
            ? `RMAN ${item.backupType} 백업 성공 기록 없음 (최근 상태 ${item.lastStatus || '-'})`
            : `RMAN ${item.backupType} 백업 지연: 마지막 성공 ${item.lastSuccessAt} (${item.hoursSinceSuccess}시간 경과, 기준 ${config.alertHours}시간)`;
        row._alerts = { [key]: { level, message } };
      }
      return row;
    }),
  };
}

// 백업 테이블이 없는 환경이면 매일 에러를 쌓지 않게 한 번만 알리고 건너뛴다 (10분 뒤 다시 확인).
let missingUntil = 0;

function isMissingTable(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth++) {
    if (current instanceof Error && /ORA-00942/.test(current.message)) return true;
    current = current instanceof Error ? current.cause : undefined;
  }
  return false;
}

// 예약 점검에서 호출: 같은 커넥션으로 수집 → 저장 → 지연 판정 태스크. 실패하거나 백업 기록이 전혀 없으면 null (점검 자체에는 영향 없음).
async function collectForScheduled(connection: oracledb.Connection, dbmsId: number | string, dbname: string): Promise<Record<string, any> | null> {
  if (Date.now() < missingUntil) return null;
  try {
    const config = await backupModel.getConfig();
    const { samples, skipped } = await backupModel.collectFromTarget(connection);
    if (skipped.length > 0) logger.info('Backup', `[${dbname}] ${skipped.join(' / ')}`);
    await backupModel.saveSamples(dbmsId, samples, config.retentionDays);
    const items = evaluateBackups(await backupModel.loadLatestByType(dbmsId), config, new Date());
    return items.length > 0 ? buildBackupTask(items, config) : null;
  } catch (error) {
    if (isMissingTable(error)) {
      if (missingUntil === 0) logger.warn('Backup', '백업 이력 테이블이 없어 수집을 건너뜁니다 (scripts/add_backup_history.sql 실행 필요)');
      missingUntil = Date.now() + 10 * 60 * 1000;
      return null;
    }
    logger.warn('Backup', `[${dbname}] 백업 이력 수집 실패 (점검 결과는 정상)`, error);
    return null;
  }
}

export interface BackupView {
  available: boolean; // 테이블이 없으면 false (설치 필요)
  config: BackupConfig;
  items: BackupStatusItem[];
}

async function getBackupStatus(dbmsId: number | string): Promise<BackupView> {
  try {
    const config = await backupModel.getConfig();
    const items = evaluateBackups(await backupModel.loadLatestByType(dbmsId), config, new Date());
    return { available: true, config, items };
  } catch (error) {
    if (isMissingTable(error)) return { available: false, config: backupModel.DEFAULT_CONFIG, items: [] };
    throw new Error('백업 현황 조회 실패', { cause: error });
  }
}

export interface BackupTrendPoint {
  backupType: string;
  status: string;
  success: boolean;
  startTime: string;
  endTime: string | null;
  durationSec: number | null;
  inputGb: number | null;
  outputGb: number | null;
}

function toTrendPoint(row: BackupHistoryRow): BackupTrendPoint {
  return {
    backupType: row.backupType,
    status: row.status,
    success: isSuccess(row.status),
    startTime: formatDateTime(row.startTime) ?? '',
    endTime: formatDateTime(row.endTime),
    durationSec: row.durationSec,
    inputGb: row.inputGb,
    outputGb: row.outputGb,
  };
}

async function getTrend(dbmsId: number | string, backupType: string, days: number): Promise<BackupTrendPoint[]> {
  try {
    return (await backupModel.loadHistory(dbmsId, days, { backupType })).map(toTrendPoint);
  } catch (error) {
    throw new Error('백업 추이 조회 실패', { cause: error });
  }
}

async function saveConfig(config: BackupConfig): Promise<void> {
  try {
    await backupModel.saveConfig(config);
  } catch (error) {
    throw new Error('백업 설정 저장 실패', { cause: error });
  }
}

export { evaluateBackups, buildBackupTask, collectForScheduled, getBackupStatus, getTrend, saveConfig };
