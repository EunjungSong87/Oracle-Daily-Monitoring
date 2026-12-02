import oracledb from 'oracledb';
import { Duplex } from 'stream';
import * as db from '../db'; // DB 연결 함수 가져오기
import { readClobAsString } from './clobUtils';
import { encrypt, decrypt } from './cryptoUtils';
import { CALL_TIMEOUT_MS } from './targetDbTimeouts';

export interface QueryResult {
  columns: string[];
  rows: Record<string, any>[];
}

export interface DbmsIdParam {
  dbmsid: number | string;
}

export interface DbmsInfo {
  id?: number | string;
  dbname: string;
  username: string;
  password?: string;
  sid: string;
  ip: string;
  port: string;
  memo?: string;
}

export interface ScriptInfo {
  id: number | string;
  name: string;
  category?: string;
  description?: string;
  sql_text: string;
  schedule?: string;
  is_active: string;
}

export interface ScheduleConfig {
  enabled: string; // 'Y' | 'N'
  runTime: string; // 'HH:MM'
}

export interface ThresholdInfo {
  id?: number | string;
  task_id: number | string;
  column_name: string;
  condition_type: string;
  operator: string;
  threshold: string;
  clevel: string;
  message?: string;
  is_active: string;
}

async function executeQuery(
  connection: oracledb.Connection,
  query: string,
  params: oracledb.BindParameters = []
): Promise<QueryResult> {
  const result = await connection.execute<Record<string, any>>(query, params, {
    outFormat: oracledb.OUT_FORMAT_OBJECT, // 객체 형식으로 반환
  });

  for (const row of result.rows ?? []) {
    for (const key of Object.keys(row)) {
      const val = row[key];
      // row data가 LOB 데이턴지 확인
      if (val instanceof Duplex) {
        // Lob은 실제로 Duplex를 상속하지만 구조적으로는 다른 인터페이스라 명시적으로 캐스팅합니다.
        row[key] = await readClobAsString(val as unknown as oracledb.Lob);
      }
    }
  }

  // 컬럼명과 데이터 반환
  return {
    columns: (result.metaData ?? []).map((col) => col.name),
    rows: result.rows ?? [],
  };
}

async function getAllDbmses(): Promise<QueryResult> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    const query =
      'select ID, DBNAME, USERNAME, SID, IP, PORT, MEMO, CREATETIME, UPDATETIME, AUTO_SCHEDULE from system.monitoring_dbms_list order by ID';
    return await executeQuery(connection, query);
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

async function getScripts(): Promise<QueryResult> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    const query =
      'select id, name, category, description, schedule, is_active, CREATED_AT, UPDATED_AT from SYSTEM.MONITORING_TASKS';
    return await executeQuery(connection, query);
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

async function getDbmsInfo(dbmsid: DbmsIdParam): Promise<any[] | null> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();

    const { dbmsid: id } = dbmsid;
    // dbname은 맨 뒤에 추가: 기존 코드가 dbconfig[0]~[5]를 위치로 접근하므로 순서를 바꾸면 안 됨.
    const query =
      'select username, password, ip, port, sid, memo, dbname from system.monitoring_dbms_list where id = :id ';
    const result = await connection.execute<any[]>(query, { id });

    // 4. 결과 반환
    // 조회 결과 반환 (결과가 없으면 undefined 반환), 비밀번호는 복호화해서 반환
    if (!result.rows || result.rows.length === 0) return null;
    const row = result.rows[0];
    row[1] = decrypt(row[1]);
    return row;
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

async function getSqlText(scriptid: { id: number | string }): Promise<string | null> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();

    const id = scriptid.id;
    const query = 'select id, name, sql_text from system.MONITORING_TASKS where id = :id ';
    const result = await connection.execute<any[]>(query, { id }, { fetchInfo: { SQL_TEXT: { type: oracledb.STRING } } });

    // 결과 반환 (결과가 없으면 null 반환)
    if (!result.rows || result.rows.length === 0) return null;
    return result.rows[0][2];
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

async function listTasks(): Promise<oracledb.Result<any[]> | []> {
  let connection: oracledb.Connection | undefined;

  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();

    const query = `SELECT id, name, sql_text FROM monitoring_tasks WHERE is_active = 'Y' order by id `;
    const result = await connection.execute<any[]>(query, {}, { fetchInfo: { SQL_TEXT: { type: oracledb.STRING } } });

    // 조회 결과 반환 (결과가 없으면 undefined 반환)
    return result || [];
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

// 대상 DBMS에 접속합니다 (모든 대상 DB 접속이 여기로 모입니다 — connectString 형식과 접속 타임아웃을 한 곳에서).
// 체크를 여러 개 돌릴 때는 태스크마다 새로 열지 말고 이 커넥션 하나를 재사용한 뒤 호출한 쪽에서 한 번만 닫아야 합니다.
async function connectToTarget(dbconfig: any[], options: db.TargetConnectOptions = {}): Promise<oracledb.Connection> {
  const config = {
    user: dbconfig[0],
    password: dbconfig[1],
    connectString: dbconfig[2] + ':' + dbconfig[3] + '/' + dbconfig[4],
  };
  return db.connectDB(config, options);
}

// dbmsid로 접속 정보를 찾아 대상 DBMS에 접속합니다. dbname도 함께 돌려줍니다.
async function connectToTargetById(
  dbmsid: DbmsIdParam,
  options: db.TargetConnectOptions = {}
): Promise<{ connection: oracledb.Connection; dbname: string }> {
  const dbconfig = await getDbmsInfo(dbmsid);
  if (!dbconfig) {
    throw new Error('DBMS 정보를 찾을 수 없습니다.');
  }
  return { connection: await connectToTarget(dbconfig, options), dbname: dbconfig[6] };
}

export interface TestConnectionInput {
  id?: number | string;
  username: string;
  password?: string;
  ip: string;
  port: string;
  sid: string;
}

// Add/Modify DBMS 팝업의 "접속 테스트" 버튼용. 수정 화면에서 비밀번호를 비워둔 채
// 테스트하면(= 기존 비밀번호를 바꾸지 않는 경우) 저장된 비밀번호를 복호화해서 씁니다.
// connectToTarget과 동일한 방식(ip:port/sid, EZCONNECT 서비스명 형식)으로 접속을
// 시도하므로, 실제 점검 실행이 겪게 될 것과 같은 에러(예: ORA-12514)를 그대로 보여줍니다.
async function testConnection(input: TestConnectionInput): Promise<void> {
  let password = input.password;
  if (!password && input.id) {
    const existing = await getDbmsInfo({ dbmsid: input.id });
    if (existing) password = existing[1];
  }

  const connection = await connectToTarget([input.username, password, input.ip, input.port, input.sid], {
    callTimeoutMs: CALL_TIMEOUT_MS.connectionTest,
  });
  await connection.close();
}

async function addDbms(dbmsInfo: DbmsInfo): Promise<number> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    const sql =
      'INSERT INTO system.monitoring_dbms_list (id, dbname, username, password, sid, ip, port, memo, createtime, updatetime) VALUES (seq_monitoring_dbms_list.nextval, :dbname, :username, :password, :sid, :ip, :port, :memo, sysdate, sysdate) ';
    const bindParams = { ...dbmsInfo, password: encrypt(dbmsInfo.password) };

    const result = await connection.execute(sql, bindParams, { autoCommit: true });

    return result.rowsAffected ?? 0;
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

async function modifyDbms(dbmsInfo: DbmsInfo): Promise<number> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();

    // 비밀번호를 비워두고 수정하면 기존 저장된 비밀번호를 유지합니다.
    const hasNewPassword = dbmsInfo.password != null && dbmsInfo.password !== '';
    const sql = hasNewPassword
      ? `update system.monitoring_dbms_list
             set DBNAME = :dbname, username = :username, password = :password, sid = :sid,
                 ip = :ip, port = :port, memo = :memo, updatetime = sysdate
             where id = :id `
      : `update system.monitoring_dbms_list
             set DBNAME = :dbname, username = :username, sid = :sid,
                 ip = :ip, port = :port, memo = :memo, updatetime = sysdate
             where id = :id `;

    const { password, ...withoutPassword } = dbmsInfo;
    const bindParams = hasNewPassword ? { ...dbmsInfo, password: encrypt(dbmsInfo.password) } : withoutPassword;

    const result = await connection.execute(sql, bindParams, { autoCommit: true }); // bind 묶음 넣기

    return result.rowsAffected ?? 0;
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

async function deleteDbms(dbmsId: Record<string, any>): Promise<number> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    const sql = 'delete from system.monitoring_dbms_list where id = :dbmsId';

    const result = await connection.execute(sql, dbmsId, { autoCommit: true });

    return result.rowsAffected ?? 0;
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

async function modifyScript(scriptInfo: ScriptInfo): Promise<number> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    const sql = `update system.monitoring_tasks
                      set name = :name, category = :category, description = :description, sql_text = :sql_text,
                          schedule = :schedule, is_active = :is_active, UPDATED_AT = sysdate
                          where id = :id `;

    const result = await connection.execute(sql, scriptInfo as unknown as oracledb.BindParameters, { autoCommit: true }); // bind 묶음 넣기

    return result.rowsAffected ?? 0;
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

async function addScript(scriptInfo: ScriptInfo): Promise<number> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    const sql = `INSERT INTO system.MONITORING_TASKS (id, name, category, description, sql_text, schedule, is_active, CREATED_AT, UPDATED_AT)
                   VALUES (:id, :name, :category, :description, :sql_text, :schedule, :is_active, sysdate, sysdate) `;


    const result = await connection.execute(sql, scriptInfo as unknown as oracledb.BindParameters, { autoCommit: true });

    return result.rowsAffected ?? 0;
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

async function deleteScript(scriptId: Record<string, any>): Promise<number> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    const sql = 'delete from SYSTEM.MONITORING_TASKS where id = :scriptId';

    const result = await connection.execute(sql, scriptId, { autoCommit: true });

    return result.rowsAffected ?? 0;
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

async function getThresholds(): Promise<QueryResult> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    const query = `select t.id, t.task_id, m.name task_name, t.column_name, t.condition_type,
                            t.operator, t.threshold, t.clevel, t.message, t.is_active
                       from system.monitoring_thresholds t
                       join system.monitoring_tasks m on m.id = t.task_id
                      order by t.id`;
    return await executeQuery(connection, query);
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

// 활성화된 임계치 규칙만 평가용으로 가져옵니다 (task_id별로 매칭).
async function getActiveThresholds(): Promise<Record<string, any>[]> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    const query = `select task_id, column_name, condition_type, operator, threshold, clevel, message
                       from system.monitoring_thresholds
                      where is_active = 'Y'`;
    const result = await executeQuery(connection, query);
    return result.rows;
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

// ── 임계치 ID 재정렬 ──
// monitoring_thresholds.id는 다른 테이블이 참조하지 않으므로, 추가/수정/삭제 때마다 같은 트랜잭션에서
// 실제 PK를 1..N(기존 id 순서 유지)으로 빈틈없이 다시 매긴다. (대상 DB·스크립트 id는 이력/티켓/진행 중 작업이
// 참조해 바꾸지 않고, 화면 번호만 1..N으로 보여준다.)
// 동시에 두 요청이 재정렬하거나 MAX+1을 같이 읽지 않도록 트랜잭션 시작 시 테이블을 EXCLUSIVE로 잠근다(커밋/롤백 때 해제).
// 시퀀스를 쓰지 않으므로(MAX+1) ALTER SEQUENCE(DDL = 암묵 커밋)가 필요 없다.

const THRESHOLD_TABLE = 'system.monitoring_thresholds';

async function lockThresholds(connection: oracledb.Connection): Promise<void> {
  await connection.execute(`LOCK TABLE ${THRESHOLD_TABLE} IN EXCLUSIVE MODE`);
}

// 이미 1..N이면 아무것도 하지 않는다. 아니면 2단계로 옮긴다:
// ① 모든 행을 기존 어떤 id와도 겹치지 않는 음수 구간(new_id - offset)으로 옮기고 ② offset을 더해 1..N으로 맞춘다.
// 각 단계 중간에 PK가 다른 행과 겹치는 순간이 없다. 반환값: id가 바뀐 행 수.
async function renumberThresholds(connection: oracledb.Connection): Promise<number> {
  const stat = await connection.execute<[number, number | null, number | null, number]>(
    `SELECT COUNT(*), MIN(id), MAX(id), NVL(MAX(ABS(id)), 0) FROM ${THRESHOLD_TABLE}`
  );
  const [count, minId, maxId, maxAbs] = stat.rows?.[0] ?? [0, null, null, 0];
  if (count === 0 || (minId === 1 && maxId === count)) return 0;

  const offset = maxAbs + count + 1;
  const moved = await connection.execute(
    `MERGE INTO ${THRESHOLD_TABLE} t
     USING (SELECT ROWID AS rid, ROW_NUMBER() OVER (ORDER BY id) AS new_id FROM ${THRESHOLD_TABLE}) s
        ON (t.ROWID = s.rid)
      WHEN MATCHED THEN UPDATE SET t.id = s.new_id - :offset`,
    { offset }
  );
  await connection.execute(`UPDATE ${THRESHOLD_TABLE} SET id = id + :offset`, { offset });
  return moved.rowsAffected ?? 0;
}

// 잠금 → 작업 → 재정렬 → 커밋을 한 트랜잭션으로. 어디서든 실패하면 전부 롤백한다.
async function withThresholdTransaction<T>(work: (connection: oracledb.Connection) => Promise<T>): Promise<T> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    await lockThresholds(connection);
    const result = await work(connection);
    await renumberThresholds(connection);
    await connection.commit();
    return result;
  } catch (error) {
    if (connection) await connection.rollback().catch(() => undefined);
    throw error;
  } finally {
    if (connection) await connection.close();
  }
}

// 수정/삭제 요청이 "화면에서 본 그 행"을 가리키는지 확인하는 조건. id가 재정렬되므로, 다른 사람이 그사이
// 행을 지워 번호가 밀렸으면 같은 id가 다른 규칙을 가리킬 수 있다 — 그때는 0건 처리(화면 새로고침 안내).
export interface ThresholdExpected {
  task_id: number | string;
  column_name: string;
  condition_type: string;
  operator: string;
  threshold: string | null;
  clevel: string;
}

const EXPECTED_ROW_SQL = `task_id = :exp_task_id AND column_name = :exp_column_name AND condition_type = :exp_condition_type
  AND operator = :exp_operator AND DECODE(threshold, :exp_threshold, 1, 0) = 1 AND clevel = :exp_clevel`;

function expectedBinds(expected: ThresholdExpected): Record<string, unknown> {
  return {
    exp_task_id: expected.task_id,
    exp_column_name: expected.column_name,
    exp_condition_type: expected.condition_type,
    exp_operator: expected.operator,
    exp_threshold: expected.threshold ?? null,
    exp_clevel: expected.clevel,
  };
}

async function addThreshold(thresholdInfo: ThresholdInfo): Promise<number> {
  return withThresholdTransaction(async (connection) => {
    // 잠근 뒤 재정렬하고 MAX+1을 쓰므로 새 행은 항상 N+1이 된다.
    await renumberThresholds(connection);
    const maxRes = await connection.execute<any[]>(`select nvl(max(id),0)+1 as nextid from ${THRESHOLD_TABLE}`);
    const nextId = maxRes.rows?.[0][0];
    const sql = `insert into ${THRESHOLD_TABLE}
                      (id, task_id, column_name, condition_type, operator, threshold, clevel, message, is_active, created_at)
                   values (:id, :task_id, :column_name, :condition_type, :operator, :threshold, :clevel, :message, :is_active, sysdate)`;
    const { task_id, column_name, condition_type, operator, threshold, clevel, message, is_active } = thresholdInfo;
    const result = await connection.execute(sql, { id: nextId, task_id, column_name, condition_type, operator, threshold, clevel, message, is_active });
    return result.rowsAffected ?? 0;
  });
}

async function modifyThreshold(thresholdInfo: ThresholdInfo, expected: ThresholdExpected): Promise<number> {
  return withThresholdTransaction(async (connection) => {
    const sql = `update ${THRESHOLD_TABLE}
                      set task_id = :task_id, column_name = :column_name, condition_type = :condition_type,
                          operator = :operator, threshold = :threshold, clevel = :clevel,
                          message = :message, is_active = :is_active
                    where id = :id AND ${EXPECTED_ROW_SQL}`;
    const { id, task_id, column_name, condition_type, operator, threshold, clevel, message, is_active } = thresholdInfo;
    const result = await connection.execute(sql, {
      id,
      task_id,
      column_name,
      condition_type,
      operator,
      threshold,
      clevel,
      message,
      is_active,
      ...expectedBinds(expected),
    });
    return result.rowsAffected ?? 0;
  });
}

async function deleteThreshold(thresholdId: number | string, expected: ThresholdExpected): Promise<number> {
  return withThresholdTransaction(async (connection) => {
    const result = await connection.execute(`delete from ${THRESHOLD_TABLE} where id = :id AND ${EXPECTED_ROW_SQL}`, {
      id: thresholdId,
      ...expectedBinds(expected),
    });
    return result.rowsAffected ?? 0;
  });
}

// 예약 실행(자동 점검) 설정을 조회합니다. 설정 행이 없으면 기본값(미사용)을 반환합니다.
async function getScheduleConfig(): Promise<ScheduleConfig> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    const query = 'select enabled, run_time from system.monitoring_schedule_config where id = 1';
    const result = await connection.execute<any[]>(query);
    if (!result.rows || result.rows.length === 0) {
      return { enabled: 'N', runTime: '07:00' };
    }
    const [enabled, runTime] = result.rows[0];
    return { enabled, runTime };
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

async function saveScheduleConfig(config: ScheduleConfig): Promise<number> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    const sql = `update system.monitoring_schedule_config
                    set enabled = :enabled, run_time = :runTime, updatetime = TO_CHAR(SYSDATE, 'YYYYMMDDHH24MISS')
                  where id = 1`;
    const result = await connection.execute(sql, config as unknown as oracledb.BindParameters, { autoCommit: true });
    return result.rowsAffected ?? 0;
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

// 자동 실행 대상 DB 목록을 지정한 id 집합으로 갱신합니다 (그 외는 전부 대상 해제).
async function setAutoScheduleTargets(dbmsIds: (number | string)[]): Promise<void> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();

    await connection.execute("update system.monitoring_dbms_list set auto_schedule = 'N'", {}, { autoCommit: false });

    if (dbmsIds.length > 0) {
      const binds: Record<string, any> = dbmsIds.reduce((acc: Record<string, any>, id, idx) => {
        acc[`id${idx}`] = id;
        return acc;
      }, {});
      const inClause = dbmsIds.map((_, idx) => `:id${idx}`).join(',');
      await connection.execute(
        `update system.monitoring_dbms_list set auto_schedule = 'Y' where id in (${inClause})`,
        binds,
        { autoCommit: false }
      );
    }

    await connection.commit();
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

// 자동 실행 대상으로 지정된 DB 목록을 가져옵니다.
async function getAutoScheduleDbmses(): Promise<QueryResult> {
  let connection: oracledb.Connection | undefined;
  try {
    const pool = await db.initializeDB();
    connection = await pool.getConnection();
    const query = "select ID, DBNAME from system.monitoring_dbms_list where auto_schedule = 'Y' order by ID";
    return await executeQuery(connection, query);
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

export {
  getAllDbmses,
  getDbmsInfo,
  connectToTarget,
  connectToTargetById,
  testConnection,
  executeQuery,
  addDbms,
  modifyDbms,
  deleteDbms,
  listTasks,
  getScripts,
  getSqlText,
  modifyScript,
  addScript,
  deleteScript,
  getThresholds,
  getActiveThresholds,
  addThreshold,
  modifyThreshold,
  deleteThreshold,
  renumberThresholds,
  getScheduleConfig,
  saveScheduleConfig,
  setAutoScheduleTargets,
  getAutoScheduleDbmses,
};
