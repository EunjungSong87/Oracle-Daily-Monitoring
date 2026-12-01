import oracledb from 'oracledb';
import * as db from '../db';

// RMAN 백업 작업 이력 (scripts/add_backup_history.sql).

export interface BackupSample {
  backupType: string; // V$RMAN_BACKUP_JOB_DETAILS.INPUT_TYPE 그대로
  status: string;
  startTime: Date;
  endTime: Date | null;
  durationSec: number | null;
  inputGb: number | null;
  outputGb: number | null;
}

const GB = 1024 ** 3;

function numberOrNull(value: unknown): number | null {
  return value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value);
}

function gb(bytes: unknown): number | null {
  const n = numberOrNull(bytes);
  return n === null ? null : Math.round((n / GB) * 1000) / 1000;
}

// ── 대상 DB (예약 점검의 커넥션 재사용) ──
// 권한이 없거나(ORA-00942/01031) RMAN을 안 쓰는 DB(최근 1일 기록 없음)면 그 사실만 skipped에 담고 빈 배열.
async function collectFromTarget(connection: oracledb.Connection): Promise<{ samples: BackupSample[]; skipped: string[] }> {
  try {
    const result = await connection.execute<Record<string, any>>(
      `SELECT input_type, status, start_time, end_time, elapsed_seconds, input_bytes, output_bytes
         FROM v$rman_backup_job_details
        WHERE start_time > SYSDATE - 1
        ORDER BY start_time`,
      {},
      { outFormat: oracledb.OUT_FORMAT_OBJECT, maxRows: 5000 }
    );
    const rows = result.rows ?? [];
    if (rows.length === 0) return { samples: [], skipped: ['RMAN: 최근 1일 백업 기록 없음'] };
    const samples = rows
      .filter((row) => row.INPUT_TYPE && row.START_TIME)
      .map((row) => ({
        backupType: String(row.INPUT_TYPE).trim(),
        status: String(row.STATUS ?? ''),
        startTime: row.START_TIME as Date,
        endTime: (row.END_TIME as Date | null) ?? null,
        durationSec: numberOrNull(row.ELAPSED_SECONDS),
        inputGb: gb(row.INPUT_BYTES),
        outputGb: gb(row.OUTPUT_BYTES),
      }));
    return { samples, skipped: [] };
  } catch (error) {
    return { samples: [], skipped: [`RMAN: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`] };
  }
}

// ── 메타데이터 DB ──

async function withPool<T>(work: (connection: oracledb.Connection) => Promise<T>): Promise<T> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    return await work(connection);
  } finally {
    if (connection) await connection.close();
  }
}

export interface BackupConfig {
  retentionDays: number;
  alertHours: number;
}

const DEFAULT_CONFIG: BackupConfig = { retentionDays: 365, alertHours: 48 };

async function getConfig(): Promise<BackupConfig> {
  return withPool(async (connection) => {
    const result = await connection.execute<Record<string, any>>(
      `SELECT retention_days, alert_hours FROM system.backup_config WHERE id = 1`,
      {},
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );
    const row = result.rows?.[0];
    return row ? { retentionDays: Number(row.RETENTION_DAYS), alertHours: Number(row.ALERT_HOURS) } : DEFAULT_CONFIG;
  });
}

async function saveConfig(config: BackupConfig): Promise<void> {
  await withPool(async (connection) => {
    await connection.execute(
      `MERGE INTO system.backup_config c USING (SELECT 1 AS id FROM dual) s ON (c.id = s.id)
        WHEN MATCHED THEN UPDATE SET retention_days = :retentionDays, alert_hours = :alertHours,
                                     updatetime = TO_CHAR(SYSDATE, 'YYYYMMDDHH24MISS')
        WHEN NOT MATCHED THEN INSERT (id, retention_days, alert_hours, updatetime)
                              VALUES (1, :retentionDays, :alertHours, TO_CHAR(SYSDATE, 'YYYYMMDDHH24MISS'))`,
      { retentionDays: config.retentionDays, alertHours: config.alertHours },
      { autoCommit: true }
    );
  });
}

// 작업 1건 = 1행 upsert (RUNNING → COMPLETED 등 갱신) + 보관 기간 지난 행 정리
async function saveSamples(dbmsId: number | string, samples: BackupSample[], retentionDays: number): Promise<void> {
  await withPool(async (connection) => {
    if (samples.length > 0) {
      await connection.executeMany(
        `MERGE INTO system.backup_history h
         USING (SELECT :dbmsId AS dbms_id, :backupType AS backup_type, :startTime AS start_time FROM dual) s
            ON (h.dbms_id = s.dbms_id AND h.backup_type = s.backup_type AND h.start_time = s.start_time)
          WHEN MATCHED THEN UPDATE SET status = :status, end_time = :endTime, duration_sec = :durationSec,
                                       input_gb = :inputGb, output_gb = :outputGb, collected_at = SYSDATE
          WHEN NOT MATCHED THEN INSERT (dbms_id, backup_type, status, start_time, end_time, duration_sec, input_gb, output_gb, collected_at)
                                VALUES (s.dbms_id, s.backup_type, :status, s.start_time, :endTime, :durationSec, :inputGb, :outputGb, SYSDATE)`,
        samples.map((sample) => ({
          dbmsId: Number(dbmsId),
          backupType: sample.backupType,
          startTime: sample.startTime,
          status: sample.status,
          endTime: sample.endTime,
          durationSec: sample.durationSec,
          inputGb: sample.inputGb,
          outputGb: sample.outputGb,
        })),
        {
          autoCommit: false,
          bindDefs: {
            dbmsId: { type: oracledb.NUMBER },
            backupType: { type: oracledb.STRING, maxSize: 30 },
            startTime: { type: oracledb.DATE },
            status: { type: oracledb.STRING, maxSize: 30 },
            endTime: { type: oracledb.DATE },
            durationSec: { type: oracledb.NUMBER },
            inputGb: { type: oracledb.NUMBER },
            outputGb: { type: oracledb.NUMBER },
          },
        }
      );
    }
    await connection.execute(`DELETE FROM system.backup_history WHERE dbms_id = :dbmsId AND start_time < TRUNC(SYSDATE) - :days`, {
      dbmsId: Number(dbmsId),
      days: retentionDays,
    });
    await connection.commit();
  });
}

export interface BackupHistoryRow {
  backupType: string;
  status: string;
  startTime: Date;
  endTime: Date | null;
  durationSec: number | null;
  inputGb: number | null;
  outputGb: number | null;
}

function toHistoryRow(row: Record<string, any>): BackupHistoryRow {
  return {
    backupType: row.BACKUP_TYPE,
    status: row.STATUS ?? '',
    startTime: row.START_TIME,
    endTime: row.END_TIME ?? null,
    durationSec: numberOrNull(row.DURATION_SEC),
    inputGb: numberOrNull(row.INPUT_GB),
    outputGb: numberOrNull(row.OUTPUT_GB),
  };
}

// DB 하나의 작업 이력 (기간: 최근 days일, 오래된 순). backupType을 주면 그 종류만.
async function loadHistory(dbmsId: number | string, days: number, filter: { backupType: string } | null = null): Promise<BackupHistoryRow[]> {
  return withPool(async (connection) => {
    const result = await connection.execute<Record<string, any>>(
      `SELECT backup_type, status, start_time, end_time, duration_sec, input_gb, output_gb
         FROM system.backup_history
        WHERE dbms_id = :dbmsId AND start_time >= TRUNC(SYSDATE) - :days
          AND (:backupType IS NULL OR backup_type = :backupType)
        ORDER BY backup_type, start_time`,
      { dbmsId: Number(dbmsId), days, backupType: filter?.backupType ?? null },
      { outFormat: oracledb.OUT_FORMAT_OBJECT, maxRows: 20000 }
    );
    return (result.rows ?? []).map(toHistoryRow);
  });
}

export interface BackupTypeSummary {
  backupType: string;
  last: BackupHistoryRow; // 가장 최근 작업
  lastSuccess: BackupHistoryRow | null; // 가장 최근 성공(COMPLETED / COMPLETED WITH WARNINGS) 작업
  failed7d: number; // 최근 7일 실패(성공도 진행 중도 아닌) 작업 수
}

const SUCCESS_SQL = `status IN ('COMPLETED', 'COMPLETED WITH WARNINGS')`;

// backup_type별 최근 작업 / 최근 성공 작업 (보관 기간 전체 기준 — 오래 멈춘 종류도 지연으로 잡히게)
async function loadLatestByType(dbmsId: number | string): Promise<BackupTypeSummary[]> {
  return withPool(async (connection) => {
    const result = await connection.execute<Record<string, any>>(
      `WITH h AS (
         SELECT backup_type, status, start_time, end_time, duration_sec, input_gb, output_gb,
                ROW_NUMBER() OVER (PARTITION BY backup_type ORDER BY start_time DESC) AS rn_all,
                CASE WHEN ${SUCCESS_SQL}
                     THEN ROW_NUMBER() OVER (PARTITION BY backup_type, CASE WHEN ${SUCCESS_SQL} THEN 1 ELSE 0 END ORDER BY start_time DESC)
                END AS rn_ok,
                SUM(CASE WHEN start_time >= SYSDATE - 7 AND NOT (${SUCCESS_SQL}) AND status NOT LIKE 'RUNNING%' THEN 1 ELSE 0 END)
                  OVER (PARTITION BY backup_type) AS failed_7d
           FROM system.backup_history
          WHERE dbms_id = :dbmsId
       )
       SELECT h.*
         FROM h
        WHERE rn_all = 1 OR rn_ok = 1
        ORDER BY backup_type`,
      { dbmsId: Number(dbmsId) },
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );
    const byType = new Map<string, BackupTypeSummary>();
    for (const row of result.rows ?? []) {
      const history = toHistoryRow(row);
      const entry = byType.get(history.backupType) ?? ({ backupType: history.backupType, lastSuccess: null, failed7d: Number(row.FAILED_7D) || 0 } as BackupTypeSummary);
      // 최근 작업이 곧 최근 성공이면 한 행이 두 역할 (rn_all = 1, rn_ok = 1)
      if (Number(row.RN_ALL) === 1) entry.last = history;
      if (Number(row.RN_OK) === 1) entry.lastSuccess = history;
      byType.set(history.backupType, entry);
    }
    return [...byType.values()].filter((entry) => entry.last);
  });
}

export { collectFromTarget, getConfig, saveConfig, saveSamples, loadHistory, loadLatestByType, DEFAULT_CONFIG };
