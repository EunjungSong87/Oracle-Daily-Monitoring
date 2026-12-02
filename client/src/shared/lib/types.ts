// 백엔드 응답 형태 (models/dbmsModel.ts의 QueryResult/ScheduleConfig, controllers/authController.ts의 /auth/me와 일치).

export type Role = 'VIEWER' | 'DBA' | 'SUPER_ADMIN';

// 화면 표시 권한의 화면 키 (services/screenAccessService.ts의 SCREENS와 같음). 계정 관리(users)는 최고관리자 고정이라 없음.
export type ScreenKey =
  | 'dashboard'
  | 'databases'
  | 'capacity'
  | 'backup'
  | 'alertLog'
  | 'dailyMonitoring'
  | 'scripts'
  | 'thresholds'
  | 'history'
  | 'issues'
  | 'realtime'
  | 'tableSpec'
  | 'statsJob'
  | 'ilmJob'
  | 'dataPump'
  | 'migrationVerify'
  | 'logReview'
  | 'objectCompare'
  | 'parameterCompare';

export interface CurrentUser {
  username: string;
  role: Role;
  screens: ScreenKey[]; // 이 사용자에게 보이는 화면 (역할 기본 + 사용자별 예외)
}

// 계정 관리 > 화면 권한 한 줄
export interface UserScreenSetting {
  key: ScreenKey;
  label: string;
  group: string;
  page: string;
  defaultRole: Role;
  roleDefault: boolean; // 이 사용자의 역할 기준 기본값
  override: boolean | null; // null = 역할 기본값 그대로
}

// GET /api/dbmslist 한 행 — 실제 컬럼은 ID, DBNAME, USERNAME, SID, IP, PORT, MEMO,
// CREATETIME, UPDATETIME, AUTO_SCHEDULE (system.monitoring_dbms_list 기준)이지만,
// 화면은 서버가 내려준 columns 순서대로 그대로 렌더링하므로 값 타입만 느슨하게 둔다.
export type DbmsRow = Record<string, unknown> & {
  ID: string | number;
  DBNAME: string;
  SID: string;
  IP: string;
  MEMO?: string;
  AUTO_SCHEDULE?: string;
};

export interface DbmsListResponse {
  columns: string[];
  rows: DbmsRow[];
}

export interface CellAlert {
  level: string;
  message?: string;
}

export type MonitoringResultRow = Record<string, unknown> & {
  _alerts?: Record<string, CellAlert>;
};

export interface MonitoringTaskResult {
  task_id?: string | number;
  task_name: string;
  success: boolean;
  error?: string;
  // 실패 유형 (서버 utils/issueKinds.ts) — 예전 이력에는 없을 수 있음
  failureKind?: 'TIMEOUT' | 'DISCONNECTED' | 'ERROR' | 'CONNECT';
  columns: string[];
  rows: MonitoringResultRow[];
}

export interface ScheduleConfig {
  enabled: string; // 'Y' | 'N'
  runTime: string; // 'HH:MM'
}

// RUN/Download 버튼이 체크된 행에서 뽑아내는 요약 정보.
export interface DbConfig {
  id: string;
  dbname: string;
  sid: string;
  ip: string;
  memo: string;
}

// ── Databases (add/modify/testConnection) ──────────────────────────────────
export interface DbmsFormPayload {
  id?: string | number;
  dbname: string;
  username: string;
  password?: string;
  sid: string;
  ip: string;
  port: string;
  memo?: string;
}

export interface TestConnectionResult {
  success: boolean;
  message: string;
}

// ── Scripts (monitoring_tasks) ──────────────────────────────────────────────
export type ScriptRow = Record<string, unknown> & {
  ID: string | number;
  NAME: string;
  CATEGORY?: string;
  DESCRIPTION?: string;
  SCHEDULE?: string;
  IS_ACTIVE: string;
};

export interface ScriptListResponse {
  columns: string[];
  rows: ScriptRow[];
}

export interface ScriptFormPayload {
  id: string | number;
  name: string;
  category?: string;
  description?: string;
  sql_text: string;
  schedule?: string;
  is_active: string;
}

// ── Thresholds ───────────────────────────────────────────────────────────────
export type ThresholdRow = Record<string, unknown> & {
  ID: string | number;
  TASK_ID: string | number;
  TASK_NAME: string;
  COLUMN_NAME: string;
  CONDITION_TYPE: string;
  OPERATOR: string;
  THRESHOLD: string;
  CLEVEL: string;
  MESSAGE?: string;
  IS_ACTIVE: string;
};

export interface ThresholdListResponse {
  columns: string[];
  rows: ThresholdRow[];
}

// 임계치 수정/삭제 때 "화면에서 본 행"의 원래 값. 임계치 id는 변경 때마다 1..N으로 재정렬되므로
// 서버가 그 id가 아직 같은 규칙인지 확인하는 데 쓴다 (다르면 409).
export interface ThresholdExpected {
  task_id: string | number;
  column_name: string;
  condition_type: string;
  operator: string;
  threshold: string;
  clevel: string;
}

export interface ThresholdFormPayload {
  id?: string | number;
  task_id: string | number;
  column_name: string;
  condition_type: string;
  operator: string;
  threshold: string;
  clevel: string;
  message?: string;
  is_active: string;
}

// ── Users ────────────────────────────────────────────────────────────────────
export interface UserSummary {
  id: number;
  username: string;
  displayName: string | null;
  role: Role;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface UserBasic {
  username: string;
  displayName: string | null;
}

export interface UserAddPayload {
  username: string;
  password: string;
  displayName?: string;
  role: Role;
}

export interface UserUpdatePayload {
  id: number;
  displayName?: string;
  role: Role;
  isActive: boolean;
  newPassword?: string;
}

// ── Issues ───────────────────────────────────────────────────────────────────
export type IssueStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export interface IssueRow {
  id: number;
  dbmsId: string | number;
  dbname: string;
  taskId: string | number;
  taskName: string;
  columnName: string;
  clevel: string;
  message: string | null;
  value: string | null;
  occurrenceCount: number;
  details: Record<string, unknown>[];
  status: IssueStatus;
  assignee: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  reopenCount: number;
  latestRunHistoryId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface IssueComment {
  id: number;
  issueId: number;
  commentType: 'COMMENT' | 'STATUS_CHANGE';
  author: string | null;
  commentText: string;
  createdAt: string;
}

export interface IssueDetail extends IssueRow {
  comments: IssueComment[];
}

// ── History ──────────────────────────────────────────────────────────────────
export interface RunHistorySummary {
  id: number;
  dbmsId: string | number;
  dbname: string;
  runAt: string;
  triggerType: 'MANUAL' | 'SCHEDULED';
  successCount: number;
  failCount: number;
}

export interface RunHistoryDetail extends RunHistorySummary {
  results: MonitoringTaskResult[];
}

// ── Table Spec ───────────────────────────────────────────────────────────────
export interface TableSpecSchemas {
  [owner: string]: 'ALL' | string[];
}

// ── Realtime ─────────────────────────────────────────────────────────────────
export interface SessionRow {
  sid: number;
  serial: number;
  username: string;
  status: string;
  waitClass: string;
  event: string | null;
  sqlId: string | null;
  program: string | null;
  machine: string | null;
  logonTime: string | null;
  lastCallEt: number | null;
  sqlElapsedSec: number | null;
  sqlExecId: number | null; // 지금 돌고 있는 실행의 번호 — 산점도에서 "아직 실행 중"인 실행을 빼는 데 씀
  dbTime: string; // 조회 시점의 DB 서버 시각 'YYYY-MM-DD HH24:MI:SS'
}

// ── Realtime: ASH / AWR (/api/realtime/ashExecutions, /api/realtime/sessionDetail) ──
export interface AshTimeRange {
  from: string;
  to: string;
}

export interface AshExecution {
  sid: number;
  serial: number;
  username: string | null;
  sqlId: string | null;
  sqlExecId: number | null;
  sqlExecStart: string | null;
  samples: number;
  firstSample: string;
  lastSample: string;
  maxElapsedSec: number | null;
  topEvent: string;
  topWaitClass: string;
  program: string | null;
  module: string | null;
  machine: string | null;
}

export interface AshSummary {
  range: AshTimeRange;
  samples: number;
  firstSample: string | null;
  lastSample: string | null;
  username: string | null;
  program: string | null;
  module: string | null;
  machine: string | null;
  events: { event: string; waitClass: string; samples: number }[];
  blockingSessions: number[];
  sqlIds: string[];
  source: 'V$ACTIVE_SESSION_HISTORY' | 'DBA_HIST_ACTIVE_SESS_HISTORY';
}

export interface LiveSessionDetail {
  sid: number;
  serial: number;
  username: string | null;
  status: string;
  osuser: string | null;
  machine: string | null;
  terminal: string | null;
  program: string | null;
  module: string | null;
  action: string | null;
  clientInfo: string | null;
  serviceName: string | null;
  spid: string | null;
  logonTime: string | null;
  lastCallEt: number | null;
  state: string | null;
  event: string | null;
  waitClass: string | null;
  waitSec: number | null;
  blockingSession: number | null;
  sqlId: string | null;
  sqlChildNumber: number | null;
  sqlExecStart: string | null;
  sqlElapsedSec: number | null;
  prevSqlId: string | null;
}

export interface SqlDetail {
  sqlId: string;
  source: 'V$SQL' | 'AWR';
  planHashValue: number | null;
  parsingSchema: string | null;
  module: string | null;
  executions: number | null;
  elapsedSec: number | null;
  cpuSec: number | null;
  bufferGets: number | null;
  diskReads: number | null;
  rowsProcessed: number | null;
  firstSeen: string | null;
  lastSeen: string | null;
  sqlText: string;
}

// 권한/라이선스 문제 등으로 그 부분만 조회하지 못했을 때.
export interface Unavailable {
  unavailable: string;
}

export interface SessionDetailResult {
  session: LiveSessionDetail | null;
  ash: AshSummary | Unavailable | null;
  sql: SqlDetail | Unavailable | null;
  sqlSource: 'CURRENT' | 'REQUESTED' | 'PREVIOUS' | null;
}

export interface RealtimeSnapshot {
  timestamp: string;
  dbNow: string; // DB 서버 현재 시각 — 다음 폴링 때 since로 넘긴다
  sessions: SessionRow[];
  // ASH의 SQL 실행 목록(산점도용). ASH 권한/라이선스가 없으면 { unavailable }.
  executions: AshExecution[] | Unavailable;
  // Blocking 체인 (GV$SESSION). 권한이 없으면 { unavailable }.
  blocking: BlockingSnapshot | Unavailable;
}

export interface BlockingNode {
  instId: number;
  sid: number;
  serial: number;
  username: string | null;
  machine: string | null;
  program: string | null;
  sqlId: string | null;
  event: string | null;
  status: string | null;
  type: string | null;
  waitSec: number | null;
  rowWaitObj: number | null;
  objectName: string | null;
  killDisabled: string | null;
  waiters: BlockingNode[];
}

export interface BlockingRoot extends BlockingNode {
  blockedSec: number;
  waiterCount: number;
}

export interface BlockingSnapshot {
  roots: BlockingRoot[];
  canKill: boolean | null;
  truncated: boolean;
}

// POST /api/statsJob/status 한 행 (DBA_SCHEDULER_JOBS + 최근 실행 이력, models/statsJobModel.ts 기준).
export type StatsJobRow = Record<string, unknown> & {
  JOB_NAME: string;
  STATE?: string | null;
  STATUS?: string | null;
  ACTUAL_START_DATE?: string | null;
};

// POST /api/ilmJob/list 한 행 (PGDBA.DEL_JOB_TABLE_LIST 기준).
export type IlmRetentionRow = Record<string, unknown> & {
  TABLE_OWNER: string;
  TABLE_NAME: string;
};

// /api/statsJob/run, /api/ilmJob/add|update 응답 — 실패도 200 + success:false로 내려온다.
export interface JobActionResult {
  success: boolean;
  message: string;
}

export interface IlmRetentionUpdatePayload {
  dbmsid: string | number;
  tableOwner: string;
  tableName: string;
  workGroup: string | null;
  deleteCycle: string | null;
  oggSyncYn: string | null;
  status: string | null;
  comments: string | null;
  memo: string | null;
}

export interface IlmRetentionAddPayload extends IlmRetentionUpdatePayload {
  stdColumn: string | null;
  rangeType: string | null;
  partitionYn: string | null;
  partitionType: string | null;
  startHighvalue: string | null;
  endHighvalue: string | null;
  stdDate: string | null;
}

// ── Object Compare (/api/objectCompare/*) ────────────────────────────────────
export type CompareResultKind = 'SAME' | 'DIFF' | 'ONLY_SOURCE' | 'ONLY_TARGET';

export interface CompareSide {
  dbmsid: string | number;
  schema: string;
}

// info=true면 참고용(예: 테이블스페이스 크기)이라 "다름" 판정에는 들어가지 않는다.
export interface CompareDiffRow {
  item: string;
  attribute: string;
  source: string | null;
  target: string | null;
  info?: boolean;
}

export interface CompareItem {
  type: string;
  name: string;
  result: CompareResultKind;
  summary: string;
  diffs: CompareDiffRow[];
  hasSourceDiff: boolean;
  // 어느 스키마 짝의 결과인지 (여러 스키마 비교). TABLESPACE는 DB 전체라 null, 계정·권한 비교는 없음.
  sourceSchema?: string | null;
  targetSchema?: string | null;
  // "다름"인 TABLE/INDEX/SEQUENCE/SYNONYM: 대상을 기준과 같게 맞추는 DDL (위험한 것은 -- 주석)
  ddl?: string[];
}

// 여러 스키마 비교의 한 짝: 기준 스키마 ↔ 대상 스키마
export interface SchemaPair {
  source: string;
  target: string;
}

export interface CompareResponse {
  source: CompareSide & { dbname: string };
  target: CompareSide & { dbname: string };
  pairs?: SchemaPair[]; // 오브젝트 비교만 (계정·권한 비교는 없음)
  types: string[];
  items: CompareItem[];
}

export interface SourceDiffLine {
  op: 'same' | 'del' | 'add';
  text: string;
  sourceLine: number | null;
  targetLine: number | null;
}

// ── Parameter Compare (/api/parameterCompare/run) ────────────────────────────
export interface ParameterSideValue {
  value: string | null;
  displayValue: string | null;
  isDefault: boolean;
}

export interface ParameterItem {
  name: string;
  result: CompareResultKind;
  envSpecific: boolean;
  hidden: boolean;
  description: string | null;
  source: ParameterSideValue | null;
  target: ParameterSideValue | null;
}

export interface ParameterCompareSide {
  dbmsid: string | number;
  dbname: string;
  instance: { instanceName: string; hostName: string; version: string } | null;
  source: 'X$' | 'X_$_VIEW' | 'V$SYSTEM_PARAMETER';
  hiddenIncluded: boolean;
}

export interface ParameterCompareResponse {
  source: ParameterCompareSide;
  target: ParameterCompareSide;
  hiddenFullyCompared: boolean;
  items: ParameterItem[];
}

// ── Data Pump (/api/dataPump/*) ──────────────────────────────────────────────
export interface DataPumpTarget {
  dbname: string;
  user: string;
  host: string;
  port: string;
  sid: string;
}

export interface DataPumpMeta {
  target: DataPumpTarget;
  // Data Pump PARALLEL(2 이상)은 Enterprise Edition에서만 된다 (Standard/Free는 ORA-39094).
  edition: { banner: string; parallelSupported: boolean };
  directories: { name: string; path: string }[];
  schemas: string[];
  dbLinks: DataPumpDbLink[]; // 이 DB에서 쓸 수 있는 DB 링크 (본인 소유 + PUBLIC)
  dbVersion: string; // v$instance.version (예: 19.0.0.0.0)
  versionNumber: number; // 19.0, 12.2 … (기능별 지원 버전 비교용)
  objectPaths: Record<ObjectPathMode, ObjectPathInfo[]>; // 모드별 오브젝트 경로 (*_EXPORT_OBJECTS)
}

// ── Data Pump 필터 (services/dataPumpFilters.ts와 같은 형식) ──

export type ObjectPathMode = 'SCHEMA' | 'TABLE' | 'DATABASE';

export interface ObjectPathInfo {
  path: string;
  named: boolean; // 이름 조건을 걸 수 있는 유형
  comments: string;
}

export type FilterKind = 'INCLUDE' | 'EXCLUDE';
export type NameOp = 'ALL' | '=' | '!=' | 'IN' | 'NOT IN' | 'LIKE' | 'NOT LIKE' | 'SUBQUERY';

export interface ObjectFilterRule {
  kind: FilterKind;
  path: string;
  op: NameOp;
  values?: string[];
  subquery?: string | null;
}

export interface ObjectFilter {
  rules: ObjectFilterRule[];
}

export interface QueryRule {
  owner?: string | null; // 소유자·테이블 둘 다 비우면 모든 테이블
  table?: string | null;
  where: string;
}

export interface SampleRule {
  owner?: string | null;
  table?: string | null;
  percent: number;
}

export interface ViewAsTable {
  owner: string;
  view: string;
  template?: string | null;
}

export interface DataFilter {
  queries?: QueryRule[];
  samples?: SampleRule[];
  dataOptions?: string[];
  viewsAsTables?: ViewAsTable[];
}

export interface DataPumpDbLink {
  name: string;
  owner: string;
  username: string | null;
  host: string | null;
}

export type DataPumpContent = 'ALL' | 'METADATA_ONLY' | 'DATA_ONLY';
// LOGTIME: 로그/화면 메시지에 시각 (12c 이상)
export type DataPumpLogtime = 'NONE' | 'STATUS' | 'LOGFILE' | 'ALL';
export type TableExistsAction = 'SKIP' | 'APPEND' | 'TRUNCATE' | 'REPLACE';

export interface DataPumpRequest {
  operation: 'EXPORT' | 'IMPORT';
  mode: 'SCHEMA' | 'TABLE' | 'FULL';
  schemas?: string[];
  tableOwner?: string | null;
  tables?: string[];
  excludeTables?: string[];
  directory: string;
  dumpfile: string;
  logfile: string;
  jobName?: string | null;
  parallel?: number;
  filesize?: string | null;
  content?: DataPumpContent;
  excludeStatistics?: boolean;
  metrics?: boolean; // METRICS=YES (12c 이상)
  logtime?: DataPumpLogtime | null; // LOGTIME (12c 이상)
  reuseDumpfiles?: boolean;
  flashbackConsistent?: boolean;
  flashbackScn?: string | null;
  tableExistsAction?: TableExistsAction;
  remapSchemas?: { from: string; to: string }[];
  remapTablespaces?: { from: string; to: string }[];
  networkLink?: string | null; // EXPORT: 링크 너머 DB를 덤프로, IMPORT: 링크 너머 DB에서 덤프 없이 바로
  tablePartitions?: { table: string; partitions: string[] }[]; // 파티션 단위 EXPORT: 테이블마다 이 파티션만 (없는 테이블은 통째로)
  partitions?: string[]; // 테이블 하나일 때의 줄임 표기
  qualifiedTables?: { owner: string; table: string }[]; // 여러 스키마 테이블 작업
  objectFilter?: ObjectFilter | null;
  dataFilter?: DataFilter | null;
  truncatePartitions?: string[]; // 파티션 단위 IMPORT 전에 대상 테이블에서 비울 파티션
}

export interface ExportSplitOptions {
  directory: string;
  filePrefix: string;
  chunkSize: string; // 예: 1T, 500G, NONE, PARTITION(파티션마다 하나 — Range 파티션 대상만)
  parallel: number;
  filesizeMode: 'AUTO' | 'NONE' | 'CUSTOM';
  customFilesize?: string | null;
  content?: DataPumpContent;
  excludeStatistics?: boolean;
  metrics?: boolean; // METRICS=YES (12c 이상)
  logtime?: DataPumpLogtime | null; // LOGTIME (12c 이상)
  flashbackConsistent?: boolean;
  flashbackScn?: string | null; // 지정하면 모든 작업(parfile 포함)이 이 SCN 시점
  reuseDumpfiles?: boolean;
  networkLink?: string | null;
  objectFilter?: ObjectFilter | null;
  dataFilter?: DataFilter | null;
}

export interface TableSizeRow {
  owner: string;
  name: string;
  bytes: number;
}

export interface ExportGroup {
  no: number;
  owners: string[]; // SCHEMA 작업은 여러 스키마를 묶을 수 있음, TABLE 작업은 소유자 하나
  mode: 'SCHEMA' | 'TABLE';
  tables: TableSizeRow[];
  excludedTables: string[];
  partitions: (PartitionRange & { owner: string; table: string })[]; // 파티션 단위로 내보내는 테이블의 파티션 (테이블별 기간 순), 없으면 빈 배열
  bytes: number;
  oversize: boolean;
  splitTables: { table: string; jobs: number[] }[]; // 여러 작업(parfile)으로 나뉜 테이블 OWNER.TABLE과 그 테이블이 든 작업 번호들
  filesize: string | null;
  expectedFiles: number;
  views: string[]; // VIEWS_AS_TABLES 작업이면 뷰 (크기 0)
  request: DataPumpRequest;
  jobName: string;
  parfile: string;
  parfileName: string;
  notes?: string[]; // 작업 설명·실행 전 TRUNCATE 문 등 (parfile에는 안 쓰고 화면에만)
  command: string;
}

export interface ExportPlanResponse {
  totalBytes: number;
  chunkBytes: number | null;
  missing: string[];
  groups: ExportGroup[];
  // 파티션을 내보내는 테이블마다 하나: 덤프와 같은 DIRECTORY에 둘 매니페스트 (파티션 Import가 읽어 기간으로 고름)
  manifests: { name: string; text: string }[];
  sizesReadAt: string; // 크기를 대상 DB에서 읽은 시각 (서버가 10분간 재사용)
  sizeNotes: string[]; // 크기 안내 (서브쿼리/QUERY로 어림, 뷰 크기 미반영)
  summary: ExportPlanSummary;
  planId: string; // 실행/저장 때 함께 보냄 (서버가 빠진 항목 확인 여부를 대조)
  filteredOut: string[]; // 사용자 필터(이름 조건)로 빠지는 테이블 OWNER.TABLE (정확한 이름)
  filterUnknown: string | null; // 서브쿼리 조건이라 미리 확인할 수 없음
  suggestions: Record<string, string[]>; // 빠진 항목 → 대소문자만 다른 실제 이름 후보 (SQL 표기)
  summaryFile: { name: string; text: string }; // parfile과 함께 남기는 요약
}

// 빠지는 항목을 사용자가 확인했다는 표시 (계획의 목록 그대로 보냄)
export interface PlanAck {
  planId: string;
  acknowledged: { missing: string[]; filteredOut: string[] };
}

export interface ExportPlanSummary {
  listed: number | null; // 올린 목록의 서로 다른 줄 수 / 고른 파티션 수 (스키마 선택이면 null)
  duplicates: number; // 같은 줄이 또 있어서 하나로 친 줄
  merged: number; // 같은 테이블을 통째로도 적어서 통째에 합쳐진 파티션 줄
  planned: number; // 계획에 들어간 줄(통째 테이블 + 파티션), 스키마 선택이면 테이블 수
  missing: number; // DB에 없어서 뺀 줄
  filteredOut: number; // 사용자 필터로 빠지는 테이블
  tables: number; // 계획에 든 서로 다른 테이블 수
  partitions: number; // 계획에 든 파티션 수
  splitTables: number; // 여러 parfile로 나뉜 테이블 수
  viewJobs: number;
  views: number;
  filters: string[]; // 적용 중인 오브젝트·데이터 필터
  warnings: string[]; // 대상과 안 맞는 남은 설정
}

export interface ParfilePreview {
  jobName: string;
  parfile: string;
  parfileName: string;
  notes?: string[]; // 작업 설명·실행 전 TRUNCATE 문 등 (parfile에는 안 쓰고 화면에만)
  command: string;
}

// 작업에 붙은 세션의 실행자 (V$SESSION)
export interface DataPumpRunner {
  username: string | null;
  osuser: string | null;
  machine: string | null;
  program: string | null;
}

export interface DataPumpJob {
  owner: string;
  jobName: string;
  source?: 'APP' | 'EXTERNAL'; // 앱에서 시작 / 앱 밖에서 직접 실행
  runner?: DataPumpRunner | null;
  logDirectory?: string | null; // 앱 작업은 이력에서, 외부 작업은 마스터 테이블에서
  logFile?: string | null;
  noLogfile?: boolean;
  operation: string;
  jobMode: string;
  state: string;
  degree: number;
  attachedSessions: number;
  progressPct: number | null;
  progressMessage: string | null;
  elapsedSec: number | null; // V$SESSION_LONGOPS — 작업 초반에는 없을 수 있음
  remainingSec: number | null; // 지금까지의 속도로 오라클이 계산한 남은 시간
  doneMb: number | null;
  totalMb: number | null;
}

// 작업 현황을 실제로 읽은 접속 (등록 정보가 다른 DB를 가리키는지 화면에서 확인용)
export interface DataPumpConnectedTo {
  user: string | null;
  dbUniqueName: string | null;
  container: string | null;
  instance: string | null;
  host: string | null;
}

export interface DataPumpJobs {
  jobs: DataPumpJob[];
  connectedTo: DataPumpConnectedTo | null;
}

export interface DataPumpLog {
  exists: boolean;
  text: string;
  truncated: boolean;
  nodeHint?: string | null; // 못 찾았을 때 RAC 노드 차이 설명 (해당 없으면 없음)
}

export type DataPumpHistoryStatus = 'RUNNING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'FAILED' | 'CANCELLED' | 'UNKNOWN';

// 메타데이터 DB에 남는 Data Pump 작업 이력 (system.datapump_job_history)
export interface DataPumpHistoryRow {
  id: number;
  dbmsId: number;
  dbname: string | null;
  jobOwner: string | null;
  jobName: string;
  operation: string;
  jobMode: string;
  targetDesc: string | null;
  directory: string;
  dumpfile: string;
  logfile: string;
  parallel: number | null;
  tableExistsAction: string | null;
  estimatedBytes: number | null;
  dumpBytes: number | null;
  startedBy: string | null;
  startedAt: string | null; // 'YYYY-MM-DD HH24:MI:SS'
  status: DataPumpHistoryStatus;
  finishedAt: string | null;
  elapsedSec: number | null;
  errorCount: number | null;
  resultMessage: string | null;
  // 실행 후 대조 (scripts/add_datapump_history_verify.sql 컬럼이 없으면 null)
  expectedItems?: { items: string[] | null; remap: { from: string; to: string }[] } | null;
  acknowledged?: { missing: string[]; filteredOut: string[]; by: string | null } | null;
  verifyStatus?: 'MATCH' | 'MISMATCH' | 'NA' | null;
  verifyDetail?: { notInLog: string[]; notInPlan: string[]; skipped: string[]; rowDiffs: string[] } | null;
  bundleId?: string | null; // Export 분할 묶음 (이관 Import 만들기)
  bundleJobNo?: number | null;
  errorSummary?: string | null;
  source?: 'APP' | 'EXTERNAL';
  runner?: DataPumpRunner | null;
  firstSeenAt?: string | null;
  cancelledBy?: string | null;
}

export interface DataPumpHistory {
  available: boolean; // 이력 테이블(scripts/add_datapump_history.sql)이 없으면 false
  rows: DataPumpHistoryRow[];
  // 그 DB에서 최근에 끝난 export들의 평균 처리 속도 (예상 크기 기준 바이트/초). 이력이 없으면 null.
  throughput: { exportBytesPerSec: number | null; samples: number };
}

// ── Data Pump: Range 파티션 단위 export/import (services/dataPumpPartitionService.ts) ──

export interface PartitionTableInfo {
  owner: string;
  name: string;
  keyColumn: string;
  keyType: string;
  partitionCount: number;
  interval: string | null;
  subpartitioning: string | null;
}

// 범위는 'YYYY-MM-DD HH24:MI:SS' — [low, high). low null = 첫 파티션, high null = MAXVALUE
export interface PartitionRange {
  name: string;
  position: number;
  highValue: string;
  known: boolean; // 범위를 날짜로 해석했는지 (못 하면 기간 선택에서 빠지고 직접 체크만)
  low: string | null;
  high: string | null;
  numRows: number | null;
  bytes: number;
}

export interface PartitionManifestEntry extends PartitionRange {
  dumpfile: string; // 이 파티션이 든 덤프 (파티션 여러 개를 한 작업으로 묶었으면 같은 덤프)
}

export interface PartitionManifest {
  kind: 'DBC_PARTITION_EXPORT';
  version: 1;
  createdAt: string;
  sourceDb: string;
  owner: string;
  table: string;
  keyColumn: string;
  keyType: string;
  interval: string | null;
  directory: string;
  partitions: PartitionManifestEntry[];
}

export interface PartitionImportJobView {
  no: number;
  dumpfile: string;
  partitions: PartitionManifestEntry[]; // 이 덤프에 든 파티션 (전부 들어감)
  extraPartitions: string[]; // 고르지 않았지만 같은 덤프라 같이 들어가는 파티션
  truncatePartitions: string[]; // 시작 전에 비울 대상 테이블 파티션
  bytes: number;
  request: DataPumpRequest;
  jobName: string;
  parfile: string;
  parfileName: string;
  notes?: string[]; // 작업 설명·실행 전 TRUNCATE 문 등 (parfile에는 안 쓰고 화면에만)
  command: string;
}

export interface PartitionImportOptions {
  directory: string;
  logPrefix: string;
  targetOwner?: string | null;
  parallel: number;
  content?: 'ALL' | 'DATA_ONLY';
  excludeStatistics?: boolean;
  metrics?: boolean;
  logtime?: DataPumpLogtime | null;
  truncateBeforeLoad?: boolean;
  objectFilter?: ObjectFilter | null;
  dataFilter?: DataFilter | null;
}

export interface PartitionImportPlan {
  jobs: PartitionImportJobView[];
  totalBytes: number;
  targetOwner: string;
  targetTableExists: boolean;
  createsTable: boolean; // 대상 테이블이 없어 첫 작업이 테이블을 만듦 → 첫 작업을 먼저 끝내야 함
  notes: string[];
}

// Object Compare "계정·권한" 탭: 두 DB의 계정/Role/Profile 목록을 합친 것 (이름마다 어느 쪽에 있는지)
export interface SecurityNameEntry {
  name: string;
  oracleMaintained?: boolean;
  inSource: boolean;
  inTarget: boolean;
}

export interface SecurityListResponse {
  users: SecurityNameEntry[];
  roles: SecurityNameEntry[];
  profiles: SecurityNameEntry[];
}

export interface SecuritySelection {
  users: string[];
  roles: string[];
  profiles: string[];
}

// ── Dashboard (첫 화면) ──
export type DashboardSignal = 'RED' | 'YELLOW' | 'GREEN' | 'GRAY';

export interface DashboardCard {
  dbmsId: number;
  dbname: string;
  memo: string | null;
  autoSchedule: boolean;
  signal: DashboardSignal;
  signalReason: string;
  lastRun: { id: number; at: string; trigger: string; criticals: number; errors: number; warns: number; failedTasks: number } | null;
  issues: { CRITICAL: number; ERROR: number; WARN: number; other: number; acknowledged: number; execFailed: number; connectFailed: boolean };
  dataPump: {
    running: { jobName: string; operation: string; startedAt: string | null }[];
    latest: { jobName: string; operation: string; status: string; finishedAt: string | null } | null;
  };
  lastScheduled: { at: string; ok: boolean } | null;
}

export interface Dashboard {
  generatedAt: string;
  cards: DashboardCard[];
  summary: { total: number; problem: number; scheduledToday: { ok: number; expected: number; runTime: string | null; enabled: boolean }; openIssues: number };
  dataPumpAvailable: boolean;
}

// ── Capacity ──
export interface CapacityConfig {
  retentionDays: number;
  alertDays: number;
  thresholdPct: number;
}

export interface CapacityItem {
  kind: 'TABLESPACE' | 'ASM';
  name: string;
  used: number;
  max: number;
  lastDay: string;
  status: 'OK' | 'REACHED' | 'NO_GROWTH' | 'INSUFFICIENT';
  usedPct: number | null;
  date: string | null;
  daysLeft: number | null;
  slopePerDay: number | null;
  samples: number;
}

export interface CapacityView {
  available: boolean;
  config: CapacityConfig;
  items: CapacityItem[];
}

export interface CapacityPoint {
  kind: string;
  name: string;
  day: string;
  used: number;
  max: number;
}

// DB 전체 합산 추이의 한 점 (그날 그 kind 항목들의 합계)
export interface CapacityTotalPoint {
  kind: 'TABLESPACE' | 'ASM';
  day: string;
  used: number;
  max: number;
}

// ── Monitoring > 백업 현황 (services/backupService.ts) ──
export interface BackupConfig {
  retentionDays: number;
  alertHours: number;
}

export interface BackupStatusItem {
  backupType: string; // V$RMAN_BACKUP_JOB_DETAILS.INPUT_TYPE (DB FULL, DB INCR, ARCHIVELOG, ...)
  lastStatus: string;
  lastStart: string;
  lastSuccessAt: string | null;
  hoursSinceSuccess: number | null;
  delayed: boolean;
  lastDurationSec: number | null;
  lastOutputGb: number | null;
  failed7d: number;
}

export interface BackupView {
  available: boolean;
  config: BackupConfig;
  items: BackupStatusItem[];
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

// ── Monitoring > Alert Log (services/alertLogService.ts) ──
export interface AlertLogSearchParams {
  dbmsId: string | number | null; // null/'' = 전체 DB
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
  oraCode?: string; // 예: ORA-00600 또는 600
  keyword?: string;
  limit?: number; // 최대 5000
  offset?: number;
}

export interface AlertLogRow {
  id: number;
  dbmsId: number;
  dbname: string | null;
  logTime: string;
  oraCode: string | null;
  messageType: string | null;
  messageLevel: number | null;
  messageText: string;
  filename: string | null;
}

export interface AlertLogSearchResult {
  rows: AlertLogRow[];
  total: number;
}

export interface AlertLogTrendPoint {
  day: string;
  oraCode: string | null;
  count: number;
}

export interface AlertLogConfig {
  retentionDays: number;
}

export interface AlertLogConfigView {
  available: boolean;
  config: AlertLogConfig;
}

// ── 이관 Import (services/dataPumpMigrationService.ts) ──
export interface MigrationBundleRow {
  bundleKey: string; // Export 묶음 id, 묶음 없는 작업은 H<이력 id>
  startedAt: string | null;
  jobs: number;
  statuses: string;
  jobNames: string;
  source: string;
  targetDesc: string | null;
}

export interface MigrationSetView {
  historyId: number;
  jobName: string;
  bundleJobNo: number | null;
  mode: 'SCHEMA' | 'TABLE';
  owners: string[];
  status: string;
  startedAt: string | null;
  items: { key: string; rows: number }[]; // Export 로그에서 실제로 나간 테이블/파티션 (기준 목록)
  dumpfile: string;
  dumpFiles: { name: string; bytes: number | null }[] | null;
  blockers: string[];
  warnings: string[];
}

export interface MigrationImportStatus {
  planId: string;
  createdAt: string | null;
  createdBy: string | null;
  targetDbmsId: number;
  omitted: number;
  jobs: { jobName: string; status: string | null; verifyStatus: string | null }[];
  status: '미완료' | '진행 중' | '불일치' | '완료';
  reason: string;
}

export interface MigrationBundleDetail {
  bundleKey: string;
  sets: MigrationSetView[];
  planned: { no: number; jobName: string; expected: string[] }[] | null;
  exportGaps: string[];
  notRun: { no: number; jobName: string; expected: string[] }[];
  duplicates: string[];
  blocked: boolean;
  placements: { tablespaces: string[]; owners: string[]; truncated: boolean; error: string | null; bySet: Record<number, string[]> };
  partitionTables: string[];
  imports: MigrationImportStatus[];
}

export interface MappingRow {
  from: string;
  to: string;
  keep: boolean; // "그대로 사용"
}

export interface RemapMapping {
  schemas: MappingRow[];
  tablespaces: MappingRow[];
}

export interface RemapSet extends RemapMapping {
  id: number;
  name: string;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface MigrationGenerateInput {
  targetDbmsId: string;
  directory: string;
  mapping: RemapMapping;
  selected: number[];
  options: {
    parallel: number;
    content: 'ALL' | 'DATA_ONLY' | 'METADATA_ONLY';
    excludeStatistics: boolean;
    metrics: boolean;
    logtime: DataPumpLogtime | null;
    tableExistsAction: TableExistsAction;
    truncatePartitions: boolean;
    objectFilter: ObjectFilter | null;
    dataFilter: DataFilter | null;
  };
  ack: { omitted: string[]; filterExcluded: string[] };
}

export interface DumpFileCheckRow {
  jobName: string;
  name: string;
  expected: number | null;
  actual: number | null;
  status: 'OK' | 'MISSING' | 'SIZE_DIFF' | 'NO_SIZE';
}

export interface MigrationJobView {
  no: number;
  jobName: string;
  exportJobName: string;
  request: DataPumpRequest;
  parfile: string;
  parfileName: string;
  command: string;
  notes: string[];
  items: number;
  destructive: boolean;
  waitFor: string[];
}

export interface MigrationPlanView {
  planId: string;
  targetDbmsId: string;
  targetDbname: string;
  omitted: string[];
  impact?: { excluded: string[]; unknown: string[]; rowFilters: string[] };
  warnings?: string[];
  fileCheck?: { rows: DumpFileCheckRow[]; blocked: boolean };
  jobs: MigrationJobView[];
}

export interface MigrationPrecheckRow {
  check: string;
  target: string;
  status: 'PASS' | 'WARN' | 'BLOCK';
  detail: string;
  sql?: string;
}

export interface PartitionHistoryRow {
  bundleId: string;
  createdAt: string;
  createdBy: string | null;
  owner: string;
  table: string;
  partitions: number;
}

// ── Import 탭 '기존 Export에서 가져오기' (services/dataPumpParfileParse.ts) ──
export interface ImportDraftExportRow {
  id: number;
  jobName: string;
  jobMode: string;
  status: string;
  startedAt: string | null;
  dumpfile: string | null;
  targetDesc: string | null;
  hasRequest: boolean;
  bundleKey: string | null;
  bundleJobs: number; // 분할 묶음의 Export 작업 수 — 2개 이상이면 이관 Import 탭에서 묶음 전체로
}

export interface ImportDraft {
  source: string;
  directory: string | null;
  dumpfile: string | null;
  mode: 'FULL' | 'SCHEMA' | 'TABLE';
  schemas: string[];
  tables: string[]; // OWNER.TABLE 또는 OWNER.TABLE:PART
  parallel: number | null;
  content: DataPumpContent | null;
  excludeStatistics: boolean | null;
  metrics: boolean | null;
  logtime: DataPumpLogtime | null;
  objectFilter: ObjectFilter;
  dataFilter: DataFilter;
  warnings: string[];
  unknownKeys: string[];
  items: string[]; // 폼에 채울 스키마/테이블 항목 (채운 뒤 다시 대조)
}

// ── Maintenance > 이관 검증 (services/migrationVerifyService.ts) ──
export interface MigrationVerifyScope {
  planId?: string;
  list?: string;
  sourceDbmsId?: string;
  targetDbmsId?: string;
  remapSetId?: string;
}

export interface MigrationVerifyPlanRow {
  planId: string;
  createdAt: string | null;
  createdBy: string | null;
  sourceDbmsId: number;
  targetDbmsId: number;
  jobs: number;
}

export interface MigrationRowCheck {
  sourceKey: string;
  targetKey: string;
  exportRows: number | null;
  importRows: number | null;
  sourceCount: number | null;
  targetCount: number | null;
  status: 'MATCH' | 'MISMATCH' | 'UNKNOWN';
  detail: string;
}

export interface MigrationTablespaceCheck {
  kind: string;
  table: string;
  object: string;
  partition: string | null;
  subpartition: string | null;
  sourceTablespace: string | null;
  expected: string | null;
  actual: string | null;
  status: '일치' | '매핑 누락 의심' | '불일치' | '대상에 없음';
}

export interface MigrationFinding {
  category: 'INVALID' | 'UNUSABLE' | 'CONSTRAINT' | 'TRIGGER' | 'NO_STATS' | 'PRIVILEGE';
  owner: string;
  name: string;
  type: string;
  table: string | null;
  partition: string | null;
  detail: string;
  origin: '원래 그랬음' | '새로 생김';
  sql: string | null;
  compilable: boolean;
}

export interface MigrationVerifyResult {
  label: string;
  sourceDbmsId: string;
  targetDbmsId: string;
  sourceDbname: string;
  targetDbname: string;
  generatedAt: string;
  rows: MigrationRowCheck[];
  rowFilters: Record<string, { kind: 'NONE' | 'QUERY' | 'SAMPLE' | 'UNKNOWN'; where: string | null }>;
  tablespaces: MigrationTablespaceCheck[];
  findings: MigrationFinding[];
  summary: {
    total: number;
    rows: { MATCH: number; MISMATCH: number; UNKNOWN: number };
    tablespaces: { match: number; mismatch: number; suspect: number; missing: number };
    cleanup: { total: number; new: number; byCategory: Record<MigrationFinding['category'], number> };
  };
  notes: string[];
}

// ── Maintenance > 로그 업로드 검토 (services/logReviewService.ts — DB 접속 없음) ──
export type LogReviewType = 'ALERT' | 'LISTENER' | 'CRS';
export type LogReviewSeverity = 'CRITICAL' | 'WARN' | 'INFO';

export interface LogReviewFinding {
  line: number;
  time: string | null;
  severity: LogReviewSeverity;
  category: string; // 'SECURITY' = 보안/접속 이상징후
  label: string;
  text: string;
  context: string[];
  contextFrom: number | null; // null = 합성 finding (띄엄띄엄한 줄 묶음)
  synthetic?: boolean;
}

export interface LogReviewSummary {
  critical: number;
  warn: number;
  info: number;
  security: number;
  total: number;
  byCategory: Record<string, number>;
}

export interface LogReviewResult {
  fileName: string;
  logType: LogReviewType;
  truncated: boolean;
  notes: string[];
  lineCount: number;
  summary: LogReviewSummary;
  findings: LogReviewFinding[];
}

// ── 계정 > 알림 설정 (services/notifyConfigService.ts) ─────────────────────────
// 비밀값(봇 토큰/웹훅 URL/SMTP 비밀번호)은 내려오지 않고 저장 여부(tokenSet/webhookSet/passwordSet)만.
export interface NotifyConfigView {
  available: boolean; // false = 테이블/메일 컬럼 없음 (.env 값으로 동작, 저장 불가) — 사유는 unavailableReason
  unavailableReason: string | null;
  source: 'db' | 'env';
  telegram: { enabled: boolean; tokenSet: boolean; chatId: string | null };
  slack: { enabled: boolean; webhookSet: boolean };
  mail: {
    enabled: boolean;
    host: string | null;
    port: number;
    secure: boolean;
    tlsInsecure: boolean;
    user: string | null;
    passwordSet: boolean;
    from: string | null;
    to: string[];
  };
  updatetime: string | null;
  updatedBy: string | null;
}

// 저장/테스트 요청. token·webhookUrl·password를 비우면 저장된 값 유지 (SMTP 계정을 비우면 인증 없이).
export interface NotifyConfigInput {
  telegram: { enabled: boolean; token: string; chatId: string };
  slack: { enabled: boolean; webhookUrl: string };
  mail: {
    enabled: boolean;
    host: string;
    port: string;
    secure: boolean;
    tlsInsecure: boolean;
    user: string;
    password: string;
    from: string;
    to: string;
  };
}

export interface NotifyChannelResult {
  channel: 'telegram' | 'slack' | 'mail';
  ok: boolean;
  message: string;
}

export interface TelegramChat {
  id: string;
  type: string;
  name: string;
}
