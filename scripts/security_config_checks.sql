-- 보안 "설정" 취약점 점검 (계정/권한/패치 베이스라인) — security_monitoring_tasks.sql(이상 행동 탐지)의
-- 반대편: 공격이 실제로 일어났는지가 아니라, 공격이 통할 수 있는 허술한 설정이 있는지를 봅니다.
--
-- 참고용 기록 파일입니다 — 이 파일을 실행하는 게 아니라, 아래 내용을 화면에서 직접 등록합니다:
--   1) Scripts 화면(Add) : NAME + SQL 입력
--   2) Thresholds 화면(Add) : 해당 task 선택 후 컬럼/조건/레벨/메시지 입력
-- 기존 monitoring_tasks/monitoring_thresholds 구조를 그대로 쓰므로 스키마 변경 없음.
-- threshold의 PATTERN/NUMERIC 평가 로직은 security_monitoring_tasks.sql 설명과 동일
-- (services/dbmsService.ts의 evaluateThreshold).
--
-- 공통 주의: 아래 체크들은 "진짜 공격"이 아니라 "허술할 수 있는 설정"을 걸러내는 것이라 오탐이
-- 섞여 있을 수 있습니다 (예: PUBLIC 권한 중 일부는 Oracle 기본 설치 상태 자체가 그렇게 돼 있음).
-- 걸린 항목은 DBA가 "이 환경에서 실제로 필요한가"를 판단해서 Threshold를 끄거나 값을 조정하세요.

-- ============================================================
-- 1) 기본/데모 계정 미잠금 (defaultAccountUnlockedCheck)
-- ============================================================
-- SCOTT/HR 등 Oracle 예제 스키마 계정이 열려 있으면 비밀번호가 공개적으로 알려진 경우가 많아
-- 가장 흔한 초기 침투 경로 중 하나입니다.

SELECT username, account_status, last_login, 1 AS VULN_FLAG
  FROM dba_users
 WHERE username IN ('SCOTT', 'HR', 'OE', 'SH', 'PM', 'IX', 'BI', 'OUTLN', 'DEMO', 'TEST', 'SPATIAL_WFS_ADMIN_USR')
   AND account_status = 'OPEN';

-- Thresholds 화면에 등록할 값:
--   컬럼명 : VULN_FLAG
--   조건유형 : NUMERIC
--   연산자 : >
--   값 : 0
--   레벨 : CRITICAL
--   메시지 : 기본/예제 계정이 잠겨있지 않음 — 사용하지 않는 계정은 ALTER USER ... ACCOUNT LOCK 필요


-- ============================================================
-- 2) 비밀번호 만료 없는 활성 계정 (passwordNoExpiryCheck)
-- ============================================================
-- PASSWORD_LIFE_TIME이 UNLIMITED인 프로파일을 쓰는 계정은 비밀번호가 한 번 새면 영구적으로
-- 유효해서 위험이 누적됩니다. Oracle 제공 계정(oracle_maintained='Y')은 제외.

SELECT u.username, p.profile, u.account_status, u.last_login, 1 AS VULN_FLAG
  FROM dba_users u
  JOIN dba_profiles p ON p.profile = u.profile AND p.resource_name = 'PASSWORD_LIFE_TIME'
 WHERE u.account_status = 'OPEN'
   AND u.oracle_maintained = 'N'
   AND p.limit = 'UNLIMITED';

-- Thresholds 화면에 등록할 값:
--   컬럼명 : VULN_FLAG
--   조건유형 : NUMERIC
--   연산자 : >
--   값 : 0
--   레벨 : WARN
--   메시지 : 비밀번호 만료 정책(PASSWORD_LIFE_TIME) 없는 계정 — 유출된 비밀번호가 영구적으로 유효함


-- ============================================================
-- 3) 로그인 잠금 정책 없는 프로파일 (noLockoutProfileCheck)
-- ============================================================
-- FAILED_LOGIN_ATTEMPTS가 UNLIMITED면 무차별 대입(brute-force) 시도를 막을 수단이 없습니다.
-- DEFAULT 프로파일 자체를 쓰는 계정은 'DEFAULT' 값이 실제로 어떤 값을 가리키는지 DEFAULT 프로파일을
-- 따로 확인해야 해서, 여기서는 DEFAULT가 아닌 프로파일에서 명시적으로 UNLIMITED인 경우만 봅니다.

SELECT p.profile, p.limit AS failed_login_attempts, 1 AS VULN_FLAG
  FROM dba_profiles p
 WHERE p.resource_name = 'FAILED_LOGIN_ATTEMPTS'
   AND p.profile != 'DEFAULT'
   AND p.limit = 'UNLIMITED'
   AND EXISTS (SELECT 1 FROM dba_users u WHERE u.profile = p.profile AND u.account_status = 'OPEN' AND u.oracle_maintained = 'N');

-- Thresholds 화면에 등록할 값:
--   컬럼명 : VULN_FLAG
--   조건유형 : NUMERIC
--   연산자 : >
--   값 : 0
--   레벨 : ERROR
--   메시지 : 로그인 실패 횟수 제한 없는 프로파일 사용 중 — brute-force 시도를 막을 수단이 없음


-- ============================================================
-- 4) 휴면 DBA 권한 계정 (dormantDbaAccountCheck)
-- ============================================================
-- DBA 롤을 가진 계정이 오래 안 쓰이면서 열려있으면, 탈취됐을 때 피해가 제일 큰데도 모니터링
-- 사각지대에 있기 쉽습니다. LAST_LOGIN은 Unified Audit의 로그인 추적이 켜져 있어야 채워지므로,
-- 이 환경에서 로그인 추적이 꺼져 있으면(모든 행이 NULL) 이 체크는 의미가 없다는 점 감안하세요.

SELECT username, last_login, 1 AS VULN_FLAG
  FROM dba_users
 WHERE account_status = 'OPEN'
   AND oracle_maintained = 'N'
   AND username IN (SELECT grantee FROM dba_role_privs WHERE granted_role = 'DBA')
   AND last_login IS NOT NULL
   AND last_login < SYSDATE - 90;

-- Thresholds 화면에 등록할 값:
--   컬럼명 : VULN_FLAG
--   조건유형 : NUMERIC
--   연산자 : >
--   값 : 0
--   레벨 : WARN
--   메시지 : DBA 권한 보유 계정이 90일 이상 미접속 — 휴면 관리자 계정 점검/잠금 검토 필요


-- ============================================================
-- 5) PUBLIC에 위험 패키지 실행권한 (publicDangerousGrantCheck)
-- ============================================================
-- UTL_HTTP/UTL_FILE 등은 일부 Oracle 버전에서 기본 설치 시 PUBLIC에 권한이 가 있는 경우가 실제로
-- 있어서, 걸리더라도 "이번에 뚫린 흔적"이 아니라 "원래부터 있던 하드닝 숙제"일 수 있습니다 —
-- WARN으로 등록해서 점검 백로그로 관리하는 걸 추천합니다.

SELECT table_name AS package_name, privilege, 1 AS VULN_FLAG
  FROM dba_tab_privs
 WHERE grantee = 'PUBLIC'
   AND table_name IN ('UTL_HTTP', 'UTL_TCP', 'UTL_SMTP', 'UTL_INADDR', 'UTL_FILE',
                       'DBMS_SCHEDULER', 'DBMS_JAVA', 'DBMS_JAVA_TEST', 'DBMS_LOB', 'DBMS_XMLGEN');

-- Thresholds 화면에 등록할 값:
--   컬럼명 : VULN_FLAG
--   조건유형 : NUMERIC
--   연산자 : >
--   값 : 0
--   레벨 : WARN
--   메시지 : PUBLIC에 위험 패키지(UTL_*/DBMS_SCHEDULER 등) 실행권한 부여됨 — 필요 없으면 REVOKE 검토


-- ============================================================
-- 6) 보안 패치 레벨 확인 (patchLevelCheck)
-- ============================================================
-- DBA_REGISTRY_HISTORY에 남은 가장 최근 패치(PSU/RU/번들패치 등) 적용 이력 기준 경과일.
-- 주의: opatch로만 바이너리를 올리고 datapatch를 안 돌렸거나, 이 뷰 자체가 제대로 안 채워지는
-- 환경에서는 숫자가 실제보다 훨씬 크게 나올 수 있습니다 — 값이 비정상적으로 크면 먼저
-- "select * from dba_registry_history order by action_time desc" 로 이력이 실제로 비어있는지
-- 확인하고, 필요하면 OS에서 opatch lsinventory로 직접 확인하세요.

SELECT MAX(action_time) AS last_patch_date,
       ROUND(SYSDATE - MAX(action_time)) AS days_since_patch
  FROM dba_registry_history;

-- Thresholds 화면에 등록할 값 (같은 컬럼에 2개 등록 — 둘 다 걸리면 더 심한 레벨만 남음):
--   컬럼명 : DAYS_SINCE_PATCH / 조건유형 : NUMERIC / 연산자 : > / 값 : 180 / 레벨 : WARN
--     메시지 : 마지막 보안 패치 적용 후 180일 경과 — 패치 계획 검토 필요
--   컬럼명 : DAYS_SINCE_PATCH / 조건유형 : NUMERIC / 연산자 : > / 값 : 365 / 레벨 : CRITICAL
--     메시지 : 마지막 보안 패치 적용 후 1년 이상 경과 — 알려진 취약점 노출 가능성 높음
