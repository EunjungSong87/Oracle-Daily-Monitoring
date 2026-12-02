import type { Request, Response } from 'express';
import * as dbmsService from '../services/dbmsService';
import * as historyService from '../services/historyService';
import * as issuesService from '../services/issuesService';
import type { IssueStatus } from '../models/issuesModel';
import type { ThresholdExpected } from '../models/dbmsModel';
import * as usersService from '../services/usersService';
import { logger } from '../utils/logger';

function errMsg(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// 모든 dbms 가져오기
async function getAllDbmses(req: Request, res: Response): Promise<void> {
  try {
    const dbmses = await dbmsService.getAllDbmses(); // 서비스 호출
    res.status(200).json(dbmses); // JSON 형식으로 응답
  } catch (error) {
    logger.error('DBMS', 'DBMS 목록 조회 오류', error);
    res.status(500).json({ error: errMsg(error) });
  }
}

// <--! 모니터링 스크립트 가져오기 -->
async function getScripts(req: Request, res: Response): Promise<void> {
  try {
    const scripts = await dbmsService.getScripts(); // 서비스 호출
    res.status(200).json(scripts); // JSON 형식으로 응답
  } catch (error) {
    logger.error('Script', '스크립트 목록 조회 오류', error);
    res.status(500).json({ error: errMsg(error) });
  }
}

async function getMonResult(req: Request, res: Response): Promise<Response | void> {
  try {
    const dbmsid = req.body;

    // 필수 데이터 유효성 검사
    if (!dbmsid) {
      return res.status(400).json({ message: 'dbmsid 정보가 필요합니다.' });
    }

    const queryResults = await dbmsService.getMonResult(dbmsid);

    res.json(queryResults);
  } catch (error) {
    logger.error('Monitor', `점검 실행 오류 (dbmsid=${req.body?.dbmsid})`, error);
    // 대상 DB 접속 실패는 사용자가 원인(ORA-12541 등)을 바로 봐야 하므로 첫 줄을 그대로 돌려준다 (testConnection과 같은 취지)
    if (error instanceof Error && error.message === '대상 DB 접속 실패') {
      const cause = error.cause instanceof Error ? error.cause.message.split('\n')[0] : '';
      return res.status(502).json({ message: cause ? `대상 DB 접속 실패: ${cause}` : '대상 DB 접속 실패' });
    }
    res.status(500).json({ message: '서버 오류 발생' });
  }
}

async function addDbms(req: Request, res: Response): Promise<Response | void> {
  try {
    const { dbname, username, password, sid, ip, port, memo } = req.body;

    const dbmsInfo = { dbname, username, password, sid, ip, port, memo }; // JSON 변수로 서비스에 전달
    const queryResults = await dbmsService.addDbms(dbmsInfo);

    return res.json(queryResults);
  } catch (error) {
    logger.error('DBMS', 'DBMS 등록 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function modifyDbms(req: Request, res: Response): Promise<Response | void> {
  try {
    const { id, dbname, username, password, sid, ip, port, memo } = req.body;
    const dbmsInfo = { id, dbname, username, password, sid, ip, port, memo };
    const queryResults = await dbmsService.modifyDbms(dbmsInfo);

    return res.json(queryResults);
  } catch (error) {
    logger.error('DBMS', 'DBMS 수정 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function deleteDbms(req: Request, res: Response): Promise<Response | void> {
  try {
    const dbmsId = req.body;

    const queryResults = await dbmsService.deleteDbms(dbmsId);

    return res.json(queryResults);
  } catch (error) {
    logger.error('DBMS', 'DBMS 삭제 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

// 접속 테스트: 실패해도 서버 오류(500)가 아니라 정상 응답(200)으로 처리합니다 —
// "접속 실패"는 이 기능이 확인하려는 정상적인 결과이지, 서버 쪽 장애가 아니기 때문입니다.
// 비밀번호는 로그에 남기지 않습니다.
async function testDbmsConnection(req: Request, res: Response): Promise<Response | void> {
  try {
    const { id, username, password, ip, port, sid } = req.body;

    if (!username || !ip || !port || !sid) {
      return res.status(400).json({ success: false, message: '아이디/IP/포트/SID는 필수입니다.' });
    }

    await dbmsService.testConnection({ id, username, password, ip, port, sid });
    return res.status(200).json({ success: true, message: '접속에 성공했습니다.' });
  } catch (error) {
    return res.status(200).json({ success: false, message: errMsg(error) });
  }
}

async function modifyScript(req: Request, res: Response): Promise<Response | void> {
  try {
    const { id, name, category, description, sql_text, schedule, is_active } = req.body;
    const scriptInfo = { id, name, category, description, sql_text, schedule, is_active };

    const queryResults = await dbmsService.modifyScript(scriptInfo);

    return res.json(queryResults);
  } catch (error) {
    logger.error('Script', '스크립트 수정 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function getSqlText(req: Request, res: Response): Promise<Response | void> {
  try {
    const { id, name } = req.body;
    // 필수 데이터 유효성 검사
    if (!id || !name) {
      return res.status(400).json({ message: 'Script 정보가 필요합니다.' });
    }
    // JSON 형태로 서비스 호출
    const queryData = { id, name }; // JSON 변수로 서비스에 전달
    const scriptconfig = await dbmsService.getSqlText(queryData);
    // 사용자 정보가 없을 경우
    if (!scriptconfig) {
      return res.status(404).json({ message: 'Script 찾을 수 없습니다.' });
    }
    // 조회된 사용자 정보를 클라이언트로 응답
    res.status(200).json({ message: 'Script 조회 성공', scriptconfig });
  } catch (error) {
    logger.error('Script', '스크립트 SQL 조회 오류', error);
    res.status(500).json({ message: '서버 오류 발생' });
  }
}

async function addScript(req: Request, res: Response): Promise<Response | void> {
  try {
    const { id, name, category, description, sql_text, schedule, is_active } = req.body;

    const scriptInfo = { id, name, category, description, sql_text, schedule, is_active }; // JSON 변수로 서비스에 전달
    const queryResults = await dbmsService.addScript(scriptInfo);

    return res.json(queryResults);
  } catch (error) {
    logger.error('Script', '스크립트 등록 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function deleteScript(req: Request, res: Response): Promise<Response | void> {
  try {
    const scriptId = req.body;

    const queryResults = await dbmsService.deleteScript(scriptId);

    return res.json(queryResults);
  } catch (error) {
    logger.error('Script', '스크립트 삭제 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function getThresholds(req: Request, res: Response): Promise<void> {
  try {
    const thresholds = await dbmsService.getThresholds();
    res.status(200).json(thresholds);
  } catch (error) {
    logger.error('Threshold', '임계치 목록 조회 오류', error);
    res.status(500).json({ error: errMsg(error) });
  }
}

async function addThreshold(req: Request, res: Response): Promise<Response | void> {
  try {
    const { task_id, column_name, condition_type, operator, threshold, clevel, message, is_active } = req.body;
    const thresholdInfo = { task_id, column_name, condition_type, operator, threshold, clevel, message, is_active };
    const queryResults = await dbmsService.addThreshold(thresholdInfo);
    return res.json(queryResults);
  } catch (error) {
    logger.error('Threshold', '임계치 등록 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

// 임계치 id는 추가/수정/삭제 때마다 1..N으로 재정렬되므로, 수정/삭제는 화면에서 본 행의 원래 값(expected)도 받아
// 그 id가 아직 같은 규칙인지 확인한다. 아니면 409 — 다른 규칙을 잘못 고치거나 지우지 않게.
const STALE_THRESHOLD = '임계치 목록이 그사이 바뀌었습니다. 새로고침한 뒤 다시 시도하세요.';

function thresholdExpectedOf(body: Record<string, any>): ThresholdExpected | null {
  const expected = body?.expected;
  if (!expected || typeof expected !== 'object') return null;
  const { task_id, column_name, condition_type, operator, threshold, clevel } = expected;
  if (task_id === undefined || !column_name || !condition_type || !operator || !clevel) return null;
  return { task_id, column_name, condition_type, operator, threshold: threshold ?? null, clevel };
}

async function modifyThreshold(req: Request, res: Response): Promise<Response | void> {
  const expected = thresholdExpectedOf(req.body);
  if (!expected || req.body.id === undefined) return res.status(400).json({ message: '수정할 임계치 정보가 올바르지 않습니다.' });
  try {
    const { id, task_id, column_name, condition_type, operator, threshold, clevel, message, is_active } = req.body;
    const thresholdInfo = { id, task_id, column_name, condition_type, operator, threshold, clevel, message, is_active };
    const queryResults = await dbmsService.modifyThreshold(thresholdInfo, expected);
    if (queryResults === 0) return res.status(409).json({ message: STALE_THRESHOLD });
    return res.json(queryResults);
  } catch (error) {
    logger.error('Threshold', '임계치 수정 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function deleteThreshold(req: Request, res: Response): Promise<Response | void> {
  const expected = thresholdExpectedOf(req.body);
  const thresholdId = req.body?.thresholdId;
  if (!expected || thresholdId === undefined) return res.status(400).json({ message: '삭제할 임계치 정보가 올바르지 않습니다.' });
  try {
    const queryResults = await dbmsService.deleteThreshold(thresholdId, expected);
    if (queryResults === 0) return res.status(409).json({ message: STALE_THRESHOLD });
    return res.json(queryResults);
  } catch (error) {
    logger.error('Threshold', '임계치 삭제 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function getScheduleConfig(req: Request, res: Response): Promise<void> {
  try {
    const config = await dbmsService.getScheduleConfig();
    res.json(config);
  } catch (error) {
    logger.error('Schedule', '예약 실행 설정 조회 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function saveScheduleConfig(req: Request, res: Response): Promise<Response | void> {
  try {
    const { enabled, runTime, dbmsIds } = req.body;
    if (!enabled || !runTime) {
      return res.status(400).json({ message: 'enabled, runTime 정보가 필요합니다.' });
    }
    await dbmsService.saveScheduleConfig({ enabled, runTime }, Array.isArray(dbmsIds) ? dbmsIds : []);
    res.json({ message: '예약 실행 설정이 저장되었습니다.' });
  } catch (error) {
    logger.error('Schedule', '예약 실행 설정 저장 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function getRunHistoryList(req: Request, res: Response): Promise<Response | void> {
  try {
    const { dbmsid, fromDate, toDate } = req.body;
    if (!dbmsid) {
      return res.status(400).json({ message: 'dbmsid 정보가 필요합니다.' });
    }
    const history = await historyService.listRunHistory(dbmsid, fromDate, toDate);
    res.json(history);
  } catch (error) {
    logger.error('History', '실행 이력 목록 조회 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function getRunHistoryDetail(req: Request, res: Response): Promise<Response | void> {
  try {
    const { id } = req.body;
    if (!id) {
      return res.status(400).json({ message: 'id 정보가 필요합니다.' });
    }
    const detail = await historyService.getRunHistoryDetail(id);
    if (!detail) {
      return res.status(404).json({ message: '이력을 찾을 수 없습니다.' });
    }
    res.json(detail);
  } catch (error) {
    logger.error('History', '실행 이력 상세 조회 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function listIssues(req: Request, res: Response): Promise<void> {
  try {
    const statusParam = typeof req.query.status === 'string' ? req.query.status : undefined;
    let statuses: IssueStatus[] | undefined;
    if (!statusParam) {
      statuses = ['OPEN', 'ACKNOWLEDGED'];
    } else if (statusParam === 'ALL') {
      statuses = undefined;
    } else {
      statuses = statusParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean) as IssueStatus[];
    }
    const issues = await issuesService.listIssues(statuses);
    res.json(issues);
  } catch (error) {
    logger.error('Issue', '이슈 목록 조회 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function getIssueDetail(req: Request, res: Response): Promise<Response | void> {
  try {
    const { id } = req.body;
    if (!id) {
      return res.status(400).json({ message: 'id 정보가 필요합니다.' });
    }
    const detail = await issuesService.getIssueDetail(id);
    if (!detail) {
      return res.status(404).json({ message: '이슈를 찾을 수 없습니다.' });
    }
    res.json(detail);
  } catch (error) {
    logger.error('Issue', '이슈 상세 조회 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function acknowledgeIssue(req: Request, res: Response): Promise<Response | void> {
  try {
    const { id } = req.body;
    if (!id) {
      return res.status(400).json({ message: 'id 정보가 필요합니다.' });
    }
    // 담당자가 비어있으면 확인 처리한 본인이 자동으로 담당자가 됩니다 (issuesModel의
    // `assignee = nvl(:assignee, assignee)` 로직).
    await issuesService.acknowledgeIssue(id, req.session.username);
    res.json({ message: '이슈를 확인 처리했습니다.' });
  } catch (error) {
    logger.error('Issue', '이슈 확인 처리 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function resolveIssue(req: Request, res: Response): Promise<Response | void> {
  try {
    const { id } = req.body;
    if (!id) {
      return res.status(400).json({ message: 'id 정보가 필요합니다.' });
    }
    await issuesService.resolveIssue(id, req.session.username);
    res.json({ message: '이슈를 해결 처리했습니다.' });
  } catch (error) {
    logger.error('Issue', '이슈 해결 처리 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function reopenIssue(req: Request, res: Response): Promise<Response | void> {
  try {
    const { id } = req.body;
    if (!id) {
      return res.status(400).json({ message: 'id 정보가 필요합니다.' });
    }
    await issuesService.reopenIssue(id, req.session.username);
    res.json({ message: '이슈를 재오픈했습니다.' });
  } catch (error) {
    logger.error('Issue', '이슈 재오픈 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function assignIssue(req: Request, res: Response): Promise<Response | void> {
  try {
    const { id, assignee } = req.body;
    if (!id || !assignee) {
      return res.status(400).json({ message: 'id, assignee 정보가 필요합니다.' });
    }
    // 자기 자신이 아닌 다른 사람에게 재배정하는 동작이라 여전히 body로 대상을 받되,
    // 실제 등록된(활성) 계정인지 검증합니다 — 자유 텍스트로 남겨두면 신뢰성 확보 목적이 무너집니다.
    const target = await usersService.findBasicByUsername(assignee);
    if (!target) {
      return res.status(400).json({ message: '등록된 사용자가 아닙니다.' });
    }
    await issuesService.assignIssue(id, assignee);
    res.json({ message: '담당자를 지정했습니다.' });
  } catch (error) {
    logger.error('Issue', '담당자 지정 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

async function addIssueComment(req: Request, res: Response): Promise<Response | void> {
  try {
    const { issueId, text } = req.body;
    if (!issueId || !text) {
      return res.status(400).json({ message: 'issueId, text 정보가 필요합니다.' });
    }
    await issuesService.addComment(issueId, req.session.username, text);
    res.json({ message: '댓글이 등록되었습니다.' });
  } catch (error) {
    logger.error('Issue', '댓글 등록 오류', error);
    res.status(500).json({ message: 'Controller : 서버 오류 발생' });
  }
}

export {
  getAllDbmses,
  getMonResult,
  addDbms,
  modifyDbms,
  deleteDbms,
  testDbmsConnection,
  getScripts,
  modifyScript,
  getSqlText,
  addScript,
  deleteScript,
  getThresholds,
  addThreshold,
  modifyThreshold,
  deleteThreshold,
  getScheduleConfig,
  saveScheduleConfig,
  getRunHistoryList,
  getRunHistoryDetail,
  listIssues,
  getIssueDetail,
  acknowledgeIssue,
  resolveIssue,
  reopenIssue,
  assignIssue,
  addIssueComment,
};
