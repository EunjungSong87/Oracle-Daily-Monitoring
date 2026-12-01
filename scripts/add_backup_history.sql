-- Monitoring > 백업 현황: DB별 RMAN 백업 작업 기록을 날마다 쌓아 마지막 성공 시각과 소요시간/용량 추이를 보여 주기 위한 스키마.
-- 메타데이터 DB에 한 번만 실행하세요. 없으면 백업 현황 화면은 "설치 필요"만 표시하고, 예약 점검의 수집은 건너뜁니다.
--
-- 예약 일일점검 때 같은 대상 DB 커넥션으로 한 번 수집합니다 (V$RMAN_BACKUP_JOB_DETAILS, 최근 1일분).
-- 작업 1건 = 1행 (같은 작업을 다시 수집하면 상태/종료 시각/용량을 덮어씀 — RUNNING이던 작업이 끝난 경우).

CREATE TABLE system.backup_history
(
    dbms_id       NUMBER         NOT NULL,
    backup_type   VARCHAR2(30)   NOT NULL,  -- V$RMAN_BACKUP_JOB_DETAILS.INPUT_TYPE 그대로 (DB FULL, DB INCR, ARCHIVELOG, CONTROLFILE, ...)
    status        VARCHAR2(30),             -- COMPLETED, COMPLETED WITH WARNINGS, FAILED, RUNNING, ...
    start_time    DATE           NOT NULL,
    end_time      DATE,
    duration_sec  NUMBER,
    input_gb      NUMBER,
    output_gb     NUMBER,
    collected_at  DATE,
    CONSTRAINT pk_backup_history PRIMARY KEY (dbms_id, backup_type, start_time)
);

CREATE TABLE system.backup_config
(
    id              NUMBER        NOT NULL,
    retention_days  NUMBER        DEFAULT 365 NOT NULL,  -- 보관 기간 (기본 1년)
    alert_hours     NUMBER        DEFAULT 48  NOT NULL,  -- 이 시간 안에 해당 backup_type의 성공 백업이 없으면 지연 → 이슈 티켓
    updatetime      VARCHAR2(20),
    CONSTRAINT pk_backup_config PRIMARY KEY (id)
);

INSERT INTO system.backup_config (id, retention_days, alert_hours) VALUES (1, 365, 48);
COMMIT;

COMMENT ON TABLE system.backup_history IS 'RMAN 백업 작업 이력 — Monitoring > 백업 현황';
