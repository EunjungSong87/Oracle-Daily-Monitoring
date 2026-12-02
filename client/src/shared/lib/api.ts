import type {
  NotifyChannelResult,
  NotifyConfigInput,
  NotifyConfigView,
  TelegramChat,
  MigrationRowCheck,
  MigrationVerifyPlanRow,
  MigrationVerifyResult,
  MigrationVerifyScope,
  ImportDraft,
  ImportDraftExportRow,
  DumpFileCheckRow,
  MigrationBundleDetail,
  MigrationBundleRow,
  MigrationGenerateInput,
  MigrationPlanView,
  MigrationPrecheckRow,
  PartitionHistoryRow,
  RemapMapping,
  RemapSet,
  AlertLogConfig,
  AlertLogConfigView,
  AlertLogSearchParams,
  AlertLogSearchResult,
  AlertLogTrendPoint,
  LogReviewResult,
  LogReviewType,
  BackupConfig,
  BackupTrendPoint,
  BackupView,
  CapacityConfig,
  CapacityPoint,
  CapacityTotalPoint,
  CapacityView,
  CurrentUser,
  Dashboard,
  DbmsFormPayload,
  DbmsListResponse,
  IlmRetentionAddPayload,
  IlmRetentionRow,
  IlmRetentionUpdatePayload,
  CompareResponse,
  CompareSide,
  SchemaPair,
  AshTimeRange,
  SessionDetailResult,
  ParameterCompareResponse,
  DataPumpHistory,
  DataPumpJobs,
  DataPumpLog,
  DataPumpMeta,
  DataPumpRequest,
  ExportPlanResponse,
  ExportSplitOptions,
  PlanAck,
  ParfilePreview,
  PartitionImportOptions,
  PartitionImportPlan,
  PartitionManifest,
  PartitionRange,
  PartitionTableInfo,
  SourceDiffLine,
  IssueDetail,
  IssueRow,
  IssueStatus,
  JobActionResult,
  MonitoringTaskResult,
  RealtimeSnapshot,
  RunHistoryDetail,
  RunHistorySummary,
  ScheduleConfig,
  ScreenKey,
  SecurityListResponse,
  SecuritySelection,
  ScriptFormPayload,
  ScriptListResponse,
  StatsJobRow,
  TableSpecSchemas,
  TestConnectionResult,
  ThresholdExpected,
  ThresholdFormPayload,
  ThresholdListResponse,
  UserAddPayload,
  UserBasic,
  UserScreenSetting,
  UserSummary,
  UserUpdatePayload,
} from './types';

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`GET ${url} failed: ${response.status}`);
  }
  return (await response.json()) as T;
}

// 서버가 거부 사유와 함께 항목 전체 목록(items — 빠진/중복된 테이블 등)을 주면 같이 들고 다닌다 (화면이 스크롤·복사 가능하게 보여 줌).
export class ApiError extends Error {
  readonly items: string[];
  constructor(message: string, items: string[] = []) {
    super(message);
    this.items = items;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}) as { message?: string; items?: string[] });
    throw new ApiError(err.message || `POST ${url} failed: ${response.status}`, Array.isArray(err.items) ? err.items : []);
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export function getCurrentUser(): Promise<CurrentUser | null> {
  return fetch('/auth/me')
    .then((response) => (response.ok ? (response.json() as Promise<CurrentUser>) : null))
    .catch((error) => {
      console.error('로그인 사용자 정보 조회 실패:', error);
      return null;
    });
}

export async function logout(): Promise<void> {
  try {
    await fetch('/auth/logout', { method: 'POST' });
  } catch (error) {
    console.error('로그아웃 실패:', error);
  }
}

export function getDbmsList(): Promise<DbmsListResponse> {
  return getJson<DbmsListResponse>('/api/dbmslist');
}

export async function runMonResult(dbmsid: string | number): Promise<MonitoringTaskResult[]> {
  const response = await fetch('/api/dbmslist/monResult', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dbmsid }),
  });
  if (!response.ok) {
    // 서버가 사유를 주면(예: 대상 DB 접속 실패: ORA-12541 ...) 그대로 보여 준다
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || `점검 실행 실패 (HTTP ${response.status})`);
  }
  return (await response.json()) as MonitoringTaskResult[];
}

export function getScheduleConfig(): Promise<ScheduleConfig> {
  return getJson<ScheduleConfig>('/api/schedule');
}

export async function saveScheduleConfig(
  config: ScheduleConfig & { dbmsIds: string[] }
): Promise<void> {
  const response = await fetch('/api/schedule', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  if (!response.ok) {
    throw new Error(`schedule save failed: ${response.status}`);
  }
}

// ── Auth ─────────────────────────────────────────────────────────────────────
export async function login(username: string, password: string): Promise<CurrentUser> {
  return postJson<CurrentUser>('/auth/login', { username, password });
}

// ── Databases (CRUD) ─────────────────────────────────────────────────────────
export function addDbms(payload: DbmsFormPayload): Promise<unknown> {
  return postJson('/api/addDbms', payload);
}

export function modifyDbms(payload: DbmsFormPayload): Promise<unknown> {
  return postJson('/api/modifyDbms', payload);
}

export function deleteDbms(dbmsId: string | number): Promise<unknown> {
  return postJson('/api/deleteDbms', { dbmsId });
}

export function testDbmsConnection(
  payload: Pick<DbmsFormPayload, 'username' | 'password' | 'sid' | 'ip' | 'port'> & { id?: string | number }
): Promise<TestConnectionResult> {
  return postJson('/api/testDbmsConnection', payload);
}

// ── Scripts (monitoring tasks) ───────────────────────────────────────────────
export function getScriptList(): Promise<ScriptListResponse> {
  return getJson('/api/scriptlist');
}

export async function getSqlText(id: string | number, name: string): Promise<string> {
  const result = await postJson<{ message: string; scriptconfig: string }>('/api/getSqlText', { id, name });
  return result.scriptconfig;
}

export function addScript(payload: ScriptFormPayload): Promise<unknown> {
  return postJson('/api/addScript', payload);
}

export function modifyScript(payload: ScriptFormPayload): Promise<unknown> {
  return postJson('/api/modifyScript', payload);
}

export function deleteScript(scriptId: string | number): Promise<unknown> {
  return postJson('/api/deleteScript', { scriptId });
}

// ── Thresholds ───────────────────────────────────────────────────────────────
export function getThresholdList(): Promise<ThresholdListResponse> {
  return getJson('/api/thresholdlist');
}

export function addThreshold(payload: ThresholdFormPayload): Promise<unknown> {
  return postJson('/api/addThreshold', payload);
}

export function modifyThreshold(payload: ThresholdFormPayload, expected: ThresholdExpected): Promise<unknown> {
  return postJson('/api/modifyThreshold', { ...payload, expected });
}

export function deleteThreshold(thresholdId: string | number, expected: ThresholdExpected): Promise<unknown> {
  return postJson('/api/deleteThreshold', { thresholdId, expected });
}

// 목록 행(또는 수정 폼의 원래 값)에서 임계치 수정/삭제용 expected를 만든다.
export function thresholdExpectedOf(row: ThresholdFormPayload): ThresholdExpected {
  const { task_id, column_name, condition_type, operator, threshold, clevel } = row;
  return { task_id, column_name, condition_type, operator, threshold, clevel };
}

// ── Users ────────────────────────────────────────────────────────────────────
export function listUsers(): Promise<UserSummary[]> {
  return getJson('/api/users');
}

export function getUsersBasic(): Promise<UserBasic[]> {
  return getJson('/api/users/basic');
}

export function addUser(payload: UserAddPayload): Promise<unknown> {
  return postJson('/api/users/add', payload);
}

export function updateUser(payload: UserUpdatePayload): Promise<unknown> {
  return postJson('/api/users/update', payload);
}

export function getUserScreens(id: number): Promise<{ available: boolean; screens: UserScreenSetting[] }> {
  return postJson('/api/users/screens', { id });
}

// screens: 화면키 → true(보이게) / false(숨김) / null(역할 기본값)
export function saveUserScreens(id: number, screens: Partial<Record<ScreenKey, boolean | null>>): Promise<unknown> {
  return postJson('/api/users/screens/save', { id, screens });
}

// ── Issues ───────────────────────────────────────────────────────────────────
export function listIssues(status: string): Promise<IssueRow[]> {
  return getJson(`/api/issues?status=${encodeURIComponent(status)}`);
}

export function getIssueDetail(id: number): Promise<IssueDetail> {
  return postJson('/api/issues/detail', { id });
}

export function acknowledgeIssue(id: number): Promise<unknown> {
  return postJson('/api/issues/acknowledge', { id });
}

export function resolveIssue(id: number): Promise<unknown> {
  return postJson('/api/issues/resolve', { id });
}

export function reopenIssue(id: number): Promise<unknown> {
  return postJson('/api/issues/reopen', { id });
}

export function assignIssue(id: number, assignee: string): Promise<unknown> {
  return postJson('/api/issues/assign', { id, assignee });
}

export function addIssueComment(issueId: number, text: string): Promise<unknown> {
  return postJson('/api/issues/comment', { issueId, text });
}

export type { IssueStatus };

// ── History ──────────────────────────────────────────────────────────────────
export function getRunHistoryList(
  dbmsid: string | number,
  fromDate?: string,
  toDate?: string
): Promise<RunHistorySummary[]> {
  return postJson('/api/history/list', { dbmsid: Number(dbmsid), fromDate, toDate });
}

export function getRunHistoryDetail(id: number): Promise<RunHistoryDetail> {
  return postJson('/api/history/detail', { id });
}

// ── Table Spec ───────────────────────────────────────────────────────────────
export function getSchemas(dbmsid: string | number): Promise<string[]> {
  return postJson('/api/tableSpec/schemas', { dbmsid });
}

export function getTables(dbmsid: string | number, owner: string): Promise<string[]> {
  return postJson('/api/tableSpec/tables', { dbmsid, owner });
}

export async function downloadTableSpec(
  dbmsid: string | number,
  schemas: TableSpecSchemas,
  tablesPerSheet: number
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch('/api/tableSpec/download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dbmsid, schemas, tablesPerSheet }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}) as { message?: string });
    throw new Error(err.message || `요청 실패: ${response.status}`);
  }
  const disposition = response.headers.get('Content-Disposition') || '';
  const match = /filename="?([^"]+)"?/.exec(disposition);
  const filename = match ? match[1] : 'table_spec.xlsx';
  const blob = await response.blob();
  return { blob, filename };
}

// ── Realtime ─────────────────────────────────────────────────────────────────
// since(DB 시각)를 주면 그 이후에 ASH에서 갱신된 SQL 실행만, 안 주면 최근 10분치를 함께 돌려준다.
export function pollSessions(dbmsid: string | number, since: string | null = null): Promise<RealtimeSnapshot> {
  return postJson('/api/realtime/sessions', { dbmsid, since });
}

export function killRealtimeSession(dbmsid: string | number, target: { instId: number; sid: number; serial: number }, confirmDbname: string): Promise<unknown> {
  return postJson('/api/realtime/killSession', { dbmsid, ...target, confirmDbname });
}

// range를 주면 그 기간의 ASH만 보고, 안 주면(세션 목록 더블클릭) 서버가 최근 10분을 본다.
export function getRealtimeSessionDetail(
  dbmsid: string | number,
  target: { sid: number; serial: number | null; sqlId?: string | null; range?: AshTimeRange | null }
): Promise<SessionDetailResult> {
  return postJson('/api/realtime/sessionDetail', {
    dbmsid,
    sid: target.sid,
    serial: target.serial,
    sqlId: target.sqlId ?? null,
    from: target.range?.from,
    to: target.range?.to,
  });
}

// ── Stats Job ────────────────────────────────────────────────────────────────
export function getStatsJobStatus(dbmsid: string | number): Promise<StatsJobRow[]> {
  return postJson('/api/statsJob/status', { dbmsid });
}

export function runStatsJob(dbmsid: string | number, jobName: string): Promise<JobActionResult> {
  return postJson('/api/statsJob/run', { dbmsid, jobName });
}

// ── ILM Partition Retention ──────────────────────────────────────────────────
export function getIlmRetentionList(dbmsid: string | number): Promise<IlmRetentionRow[]> {
  return postJson('/api/ilmJob/list', { dbmsid });
}

export function addIlmRetention(payload: IlmRetentionAddPayload): Promise<JobActionResult> {
  return postJson('/api/ilmJob/add', payload);
}

export function updateIlmRetention(payload: IlmRetentionUpdatePayload): Promise<JobActionResult> {
  return postJson('/api/ilmJob/update', payload);
}

// ── Object Compare ───────────────────────────────────────────────────────────
export function getCompareSchemas(dbmsid: string | number): Promise<string[]> {
  return postJson('/api/objectCompare/schemas', { dbmsid });
}

// 여러 스키마 짝을 한 번에 비교 (짝마다 기준 스키마 ↔ 대상 스키마)
export function runObjectCompare(
  sourceDbmsId: string | number,
  targetDbmsId: string | number,
  pairs: SchemaPair[],
  types: string[],
  ignoreTablespace: boolean
): Promise<CompareResponse> {
  return postJson('/api/objectCompare/run', { source: { dbmsid: sourceDbmsId }, target: { dbmsid: targetDbmsId }, pairs, types, ignoreTablespace });
}

export function getSecurityLists(sourceDbmsId: string | number, targetDbmsId: string | number): Promise<SecurityListResponse> {
  return postJson('/api/objectCompare/security/lists', { source: { dbmsid: sourceDbmsId }, target: { dbmsid: targetDbmsId } });
}

// 계정·권한 비교 — 결과 형식은 오브젝트 비교와 같다 (schema는 빈 값).
export function runSecurityCompare(
  sourceDbmsId: string | number,
  targetDbmsId: string | number,
  selection: SecuritySelection
): Promise<CompareResponse> {
  return postJson('/api/objectCompare/security/run', { source: { dbmsid: sourceDbmsId }, target: { dbmsid: targetDbmsId }, selection });
}

export function getSourceDiff(source: CompareSide, target: CompareSide, type: string, name: string): Promise<SourceDiffLine[]> {
  return postJson('/api/objectCompare/sourceDiff', { source, target, type, name });
}

// ── Parameter Compare ────────────────────────────────────────────────────────
export function runParameterCompare(sourceDbmsId: string | number, targetDbmsId: string | number): Promise<ParameterCompareResponse> {
  return postJson('/api/parameterCompare/run', { sourceDbmsId, targetDbmsId });
}

// ── Dashboard / Capacity (메타데이터 DB만) ───────────────────────────────────
export function getDashboard(): Promise<Dashboard> {
  return getJson('/api/dashboard');
}

export function getCapacity(dbmsid: string | number): Promise<CapacityView> {
  return postJson('/api/capacity', { dbmsid });
}

export async function getCapacityTrend(dbmsid: string | number, kind: string, name: string, days = 365): Promise<CapacityPoint[]> {
  const { points } = await postJson<{ points: CapacityPoint[] }>('/api/capacity/trend', { dbmsid, kind, name, days });
  return points;
}

// DB 전체 합산 추이 — TABLESPACE 합계 / ASM 합계가 kind별로 따로 온다.
export async function getCapacityTotalTrend(dbmsid: string | number, days = 365): Promise<CapacityTotalPoint[]> {
  const { points } = await postJson<{ points: CapacityTotalPoint[] }>('/api/capacity/trend/total', { dbmsid, days });
  return points;
}

export function saveCapacityConfig(config: CapacityConfig): Promise<unknown> {
  return postJson('/api/capacity/config', config);
}

// ── 백업 현황 (메타데이터 DB만) ─────────────────────────────────────────────
export function getBackupStatus(dbmsid: string | number): Promise<BackupView> {
  return postJson('/api/backup', { dbmsid });
}

export async function getBackupTrend(dbmsid: string | number, backupType: string, days = 90): Promise<BackupTrendPoint[]> {
  const { points } = await postJson<{ points: BackupTrendPoint[] }>('/api/backup/trend', { dbmsid, backupType, days });
  return points;
}

export function saveBackupConfig(config: BackupConfig): Promise<unknown> {
  return postJson('/api/backup/config', config);
}

// ── Alert Log (메타데이터 DB만) ──────────────────────────────────────────────
export function searchAlertLog(params: AlertLogSearchParams): Promise<AlertLogSearchResult> {
  return postJson('/api/alertLog/search', params);
}

export async function getAlertLogTrend(params: AlertLogSearchParams): Promise<AlertLogTrendPoint[]> {
  const { points } = await postJson<{ points: AlertLogTrendPoint[] }>('/api/alertLog/trend', params);
  return points;
}

export function getAlertLogConfig(): Promise<AlertLogConfigView> {
  return getJson('/api/alertLog/config');
}

export function saveAlertLogConfig(config: AlertLogConfig): Promise<unknown> {
  return postJson('/api/alertLog/config', config);
}

// ── Data Pump ────────────────────────────────────────────────────────────────
// 화면 목록의 이름은 DB의 정확한 이름(예: QTest)이라, 서버에 보낼 때는 SQL 표기로 바꾼다 — 서버는 따옴표 없는 이름을 대문자로 읽는다.
const PLAIN_IDENTIFIER = /^[A-Z][A-Z0-9_$#]{0,127}$/;
export function sqlName(name: string): string {
  return PLAIN_IDENTIFIER.test(name) ? name : `"${name}"`;
}

export function getDataPumpMeta(dbmsid: string | number): Promise<DataPumpMeta> {
  return postJson('/api/dataPump/meta', { dbmsid });
}

// 스키마(schemas) 또는 "OWNER.TABLE" 목록 텍스트(tableList) 중 하나로 분할 계획을 만든다.
// 스키마의 뷰 목록 (VIEWS_AS_TABLES, networkLink면 링크 너머)
export async function getDataPumpViews(dbmsid: string | number, owner: string, networkLink: string | null = null): Promise<string[]> {
  const { views } = await postJson<{ views: string[] }>('/api/dataPump/views', { dbmsid, owner: sqlName(owner), networkLink });
  return views;
}

export async function getDataPumpLinkSchemas(dbmsid: string | number, networkLink: string): Promise<string[]> {
  const { schemas } = await postJson<{ schemas: string[] }>('/api/dataPump/linkSchemas', { dbmsid, networkLink });
  return schemas;
}

export function planDataPumpExport(
  dbmsid: string | number,
  source: { schemas?: string[]; tableList?: string; partitionSource?: { owner: string; table: string; partitions: string[] }; refreshSizes?: boolean },
  options: ExportSplitOptions
): Promise<ExportPlanResponse> {
  // 스키마/파티션 대상은 화면 목록에서 고른 정확한 이름 → SQL 표기 (테이블 목록 텍스트는 사용자가 쓴 그대로)
  const wire = {
    ...source,
    schemas: source.schemas?.map(sqlName),
    partitionSource: source.partitionSource && {
      owner: sqlName(source.partitionSource.owner),
      table: sqlName(source.partitionSource.table),
      partitions: source.partitionSource.partitions.map(sqlName),
    },
  };
  return postJson('/api/dataPump/exportPlan', { dbmsid, ...wire, options });
}

// networkLink가 있으면 링크 너머(데이터를 읽는) DB의 SCN
export async function getDataPumpScn(dbmsid: string | number, networkLink: string | null = null): Promise<string> {
  const { scn } = await postJson<{ scn: string }>('/api/dataPump/currentScn', { dbmsid, networkLink });
  return scn;
}

export function previewDataPump(dbmsid: string | number, request: DataPumpRequest): Promise<ParfilePreview> {
  return postJson('/api/dataPump/preview', { dbmsid, request });
}

// estimatedBytes: 분할 계획의 예상 크기 — 이력에 같이 남겨 둔다.
export function startDataPump(
  dbmsid: string | number,
  request: DataPumpRequest,
  confirmDbname?: string,
  estimatedBytes?: number,
  plan?: PlanAck
): Promise<{ jobName: string; jobNames?: string[] }> {
  return postJson('/api/dataPump/start', { dbmsid, request, confirmDbname, estimatedBytes, ...plan });
}

// includeExternal: 예상 시간 계산(평균 속도)에 앱 밖에서 직접 돌린 작업 기록도 쓸지
export function getDataPumpHistory(dbmsid: string | number, includeExternal = false): Promise<DataPumpHistory> {
  return postJson('/api/dataPump/history', { dbmsid, includeExternal });
}

export function getDataPumpJobs(dbmsid: string | number): Promise<DataPumpJobs> {
  return postJson('/api/dataPump/jobs', { dbmsid });
}

// 외부(직접 실행) 작업은 confirmDbname(대상 DB명 직접 입력)이 있어야 서버가 취소한다
export function cancelDataPumpJob(dbmsid: string | number, owner: string, jobName: string, confirmDbname?: string): Promise<unknown> {
  return postJson('/api/dataPump/cancel', { dbmsid, owner: sqlName(owner), jobName: sqlName(jobName), confirmDbname });
}

// job을 넘기면 로그를 못 찾았을 때 서버가 RAC 노드 차이(작업 MASTER 노드 ≠ 앱 접속 노드)를 nodeHint로 알려 준다.
export function readDataPumpLog(
  dbmsid: string | number,
  directory: string,
  logfile: string,
  job: { owner?: string | null; jobName?: string | null } | null = null
): Promise<DataPumpLog> {
  return postJson('/api/dataPump/log', { dbmsid, directory, logfile, owner: job?.owner ?? null, jobName: job?.jobName ?? null });
}

// 한 요청에 담는 파일 내용 합계 (서버 JSON 한도 10MB보다 넉넉히 작게). 파일 하나가 이보다 크면 그 파일만 따로 보낸다.
const SAVE_BATCH_CHARS = 3 * 1024 * 1024;

// parfile/실행 스크립트/매니페스트를 DB 서버 DIRECTORY에 저장. overwrite가 아니면 이미 있는 파일은 skipped로 돌아온다.
// 파일이 많거나 크면(긴 테이블 목록, 파티션 수천 개 매니페스트) 여러 요청으로 나눠 보내고 결과를 합친다.
export async function saveDataPumpFiles(
  dbmsid: string | number,
  directory: string,
  files: { name: string; content: string }[],
  overwrite: boolean,
  plan?: PlanAck
): Promise<{ written: string[]; skipped: string[] }> {
  const batches: { name: string; content: string }[][] = [];
  let size = 0;
  for (const file of files) {
    const current = batches[batches.length - 1];
    if (current && size + file.content.length <= SAVE_BATCH_CHARS) {
      current.push(file);
      size += file.content.length;
    } else {
      batches.push([file]);
      size = file.content.length;
    }
  }
  const result = { written: [] as string[], skipped: [] as string[] };
  for (const batch of batches) {
    const part = await postJson<{ written: string[]; skipped: string[] }>('/api/dataPump/saveFiles', { dbmsid, directory, files: batch, overwrite, ...plan });
    result.written.push(...part.written);
    result.skipped.push(...part.skipped);
  }
  return result;
}

// ── Data Pump: Range 파티션 단위 export/import ──

export async function getPartitionTables(dbmsid: string | number, owner: string): Promise<PartitionTableInfo[]> {
  const { tables } = await postJson<{ tables: PartitionTableInfo[] }>('/api/dataPump/partition/tables', { dbmsid, owner: sqlName(owner) });
  return tables;
}

export function getPartitionList(dbmsid: string | number, owner: string, table: string): Promise<{ table: PartitionTableInfo; partitions: PartitionRange[] }> {
  return postJson('/api/dataPump/partition/list', { dbmsid, owner: sqlName(owner), table: sqlName(table) });
}

// DB 서버 DIRECTORY에 있는 매니페스트(.json) 읽기
// ── Import 탭 '기존 Export에서 가져오기' (작업 이력 / parfile / 로그 — 대상 DB에 새 조회 없음) ──
export async function getImportDraftExports(dbmsid: string | number): Promise<ImportDraftExportRow[]> {
  const { rows } = await postJson<{ rows: ImportDraftExportRow[] }>('/api/dataPump/importDraft/exports', { dbmsid });
  return rows;
}

export function getImportDraft(
  dbmsid: string | number,
  input: { source: 'HISTORY'; historyId: number } | { source: 'PARFILE'; text: string } | { source: 'LOG'; directory: string; logfile: string }
): Promise<ImportDraft> {
  return postJson('/api/dataPump/importDraft', { dbmsid, ...input });
}

// ── 이관 Import (Export 이력 → Import 생성 → 사전 점검) ──
export async function getMigrationBundles(dbmsid: string | number): Promise<MigrationBundleRow[]> {
  const { rows } = await postJson<{ rows: MigrationBundleRow[] }>('/api/dataPump/migration/bundles', { dbmsid });
  return rows;
}

export function getMigrationBundle(dbmsid: string | number, bundleKey: string): Promise<MigrationBundleDetail> {
  return postJson('/api/dataPump/migration/bundle', { dbmsid, bundleKey });
}

export function generateMigration(dbmsid: string | number, bundleKey: string, input: MigrationGenerateInput): Promise<MigrationPlanView> {
  return postJson('/api/dataPump/migration/generate', { dbmsid, bundleKey, ...input });
}

export function getMigrationPlan(planId: string): Promise<MigrationPlanView> {
  return postJson('/api/dataPump/migration/plan', { planId });
}

export function checkMigrationFiles(planId: string): Promise<{ rows: DumpFileCheckRow[]; blocked: boolean }> {
  return postJson('/api/dataPump/migration/files', { planId });
}

export function precheckMigration(planId: string): Promise<{ rows: MigrationPrecheckRow[]; blocked: boolean; sizeNote: string }> {
  return postJson('/api/dataPump/migration/precheck', { planId });
}

export async function getRemapSets(): Promise<RemapSet[]> {
  const { rows } = await postJson<{ rows: RemapSet[] }>('/api/dataPump/remapSets', {});
  return rows;
}

export function saveRemapSet(name: string, mapping: RemapMapping): Promise<unknown> {
  return postJson('/api/dataPump/remapSets/save', { name, mapping });
}

export function deleteRemapSet(id: number): Promise<unknown> {
  return postJson('/api/dataPump/remapSets/delete', { id });
}

export async function getPartitionHistory(dbmsid: string | number): Promise<PartitionHistoryRow[]> {
  const { rows } = await postJson<{ rows: PartitionHistoryRow[] }>('/api/dataPump/partition/historyList', { dbmsid });
  return rows;
}

export function getPartitionHistoryManifest(dbmsid: string | number, bundleId: string, owner: string, table: string): Promise<{ text: string }> {
  return postJson('/api/dataPump/partition/historyManifest', { dbmsid, bundleId, owner, table });
}

export function readPartitionManifest(dbmsid: string | number, directory: string, file: string): Promise<{ manifest: PartitionManifest; text: string }> {
  return postJson('/api/dataPump/partition/manifest', { dbmsid, directory, file });
}

// manifest: 매니페스트 원문(JSON 텍스트)
export function planPartitionImport(
  dbmsid: string | number,
  manifest: string,
  partitions: string[],
  options: PartitionImportOptions
): Promise<PartitionImportPlan> {
  return postJson('/api/dataPump/partition/importPlan', { dbmsid, manifest, partitions, options });
}

// ── Maintenance > 이관 검증 ──
export async function getMigrationVerifyPlans(): Promise<MigrationVerifyPlanRow[]> {
  const { rows } = await postJson<{ rows: MigrationVerifyPlanRow[] }>('/api/migrationVerify/plans', {});
  return rows;
}

export function runMigrationVerify(scope: MigrationVerifyScope): Promise<MigrationVerifyResult> {
  return postJson('/api/migrationVerify/run', { scope });
}

export async function countMigrationVerify(scope: MigrationVerifyScope, targetKeys: string[]): Promise<MigrationRowCheck[]> {
  const { rows } = await postJson<{ rows: MigrationRowCheck[] }>('/api/migrationVerify/count', { scope, targetKeys });
  return rows;
}

export async function compileMigrationVerify(
  scope: MigrationVerifyScope,
  objects: { owner: string; name: string; type: string }[],
  confirmDbname: string
): Promise<{ owner: string; name: string; type: string; ok: boolean; status: string | null; error: string | null }[]> {
  const { results } = await postJson<{ results: { owner: string; name: string; type: string; ok: boolean; status: string | null; error: string | null }[] }>('/api/migrationVerify/compile', { scope, objects, confirmDbname });
  return results;
}

// 이관 결과 보고용 엑셀 (화면의 검증 결과를 그대로 보낸다)
export async function downloadMigrationVerifyExcel(result: MigrationVerifyResult): Promise<void> {
  const response = await fetch('/api/migrationVerify/excel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ result }) });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}) as { message?: string });
    throw new ApiError(err.message || `엑셀 내보내기 실패: ${response.status}`);
  }
  const url = URL.createObjectURL(await response.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `migration_verify_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ── Maintenance > 로그 업로드 검토 (DB 접속 없음, 저장 없음) ──
export interface AnalyzeLogReviewRequest {
  logType: LogReviewType;
  fileName: string;
  content: string;
  clientTruncated?: boolean; // 브라우저가 앞(오래된) 부분을 버리고 보냄
  // 대용량 리스너 로그: 브라우저가 골라낸 줄마다의 원본 줄 번호와 원본 전체 줄 수
  lineNumbers?: number[];
  sourceLines?: number;
}

export function analyzeLogReview(request: AnalyzeLogReviewRequest): Promise<LogReviewResult> {
  return postJson('/api/logReview/analyze', request);
}

export async function downloadLogReviewExcel(result: LogReviewResult): Promise<void> {
  const response = await fetch('/api/logReview/excel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ result }) });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}) as { message?: string });
    throw new ApiError(err.message || `엑셀 내보내기 실패: ${response.status}`);
  }
  const url = URL.createObjectURL(await response.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `log_review_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ── 계정 > 알림 설정 ─────────────────────────────────────────────────────────
export function getNotifyConfig(): Promise<NotifyConfigView> {
  return getJson('/api/notify/config');
}

export function saveNotifyConfig(input: NotifyConfigInput): Promise<unknown> {
  return postJson('/api/notify/config/save', input);
}

export function testNotify(input: NotifyConfigInput): Promise<NotifyChannelResult[]> {
  return postJson('/api/notify/test', input);
}

export function findTelegramChats(token: string): Promise<TelegramChat[]> {
  return postJson('/api/notify/telegram/chats', { token });
}
