import { useEffect, useRef, useState, type ReactElement } from 'react';
import Chart from 'chart.js/auto';
import { AppHeader } from '../../shared/components/AppHeader';
import { PageHeader } from '../../shared/components/PageHeader';
import { ToastHost } from '../../shared/components/ToastHost';
import { canSee, useCurrentUser } from '../../shared/hooks/useCurrentUser';
import { getBackupStatus, getBackupTrend, getDbmsList, saveBackupConfig } from '../../shared/lib/api';
import { showToast } from '../../shared/lib/toastStore';
import { urlParam } from '../../shared/lib/urlParams';
import type { BackupConfig, BackupStatusItem, BackupTrendPoint, BackupView, DbmsRow } from '../../shared/lib/types';

// Monitoring > 백업 현황: 예약 일일점검이 하루 한 번 쌓는 RMAN 백업 작업 기록(메타데이터 DB)으로
// backup_type별 마지막 성공 시각·지연 여부와 소요시간/용량 추이를 본다. 이 화면은 대상 DB에 접속하지 않는다.

function isSuccess(status: string): boolean {
  return status === 'COMPLETED' || status === 'COMPLETED WITH WARNINGS';
}

function formatDuration(sec: number | null): string {
  if (sec === null) return '-';
  if (sec < 60) return `${Math.round(sec)}초`;
  const minutes = Math.round(sec / 60);
  return minutes < 60 ? `${minutes}분` : `${Math.floor(minutes / 60)}시간 ${minutes % 60}분`;
}

function formatAgo(hours: number | null): string {
  if (hours === null) return '성공 기록 없음';
  if (hours < 1) return '1시간 이내';
  if (hours < 24) return `${Math.round(hours)}시간 전`;
  return `${Math.floor(hours / 24)}일 ${Math.round(hours % 24)}시간 전`;
}

function formatGb(gb: number | null): string {
  if (gb === null) return '-';
  return gb >= 100 ? `${Math.round(gb)} GB` : `${Math.round(gb * 100) / 100} GB`;
}

// 카드 색: 지연 = 빨강, 최근 작업 실패/7일 내 실패 = 노랑, 그 외 = 초록
function signal(item: BackupStatusItem): 'RED' | 'YELLOW' | 'GREEN' {
  if (item.delayed) return 'RED';
  if ((!isSuccess(item.lastStatus) && !item.lastStatus.startsWith('RUNNING')) || item.failed7d > 0) return 'YELLOW';
  return 'GREEN';
}

function StatusBadge({ status }: { status: string }): ReactElement {
  const cls = isSuccess(status) ? (status === 'COMPLETED' ? 'bk-status-ok' : 'issue-badge-warn') : status.startsWith('RUNNING') ? 'issue-badge-info' : 'issue-badge-error';
  return <span className={`issue-badge ${cls}`}>{status || '-'}</span>;
}

function TrendChart({ points }: { points: BackupTrendPoint[] }): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvasRef.current) return;
    const chart = new Chart(canvasRef.current, {
      data: {
        labels: points.map((point) => point.startTime),
        datasets: [
          {
            type: 'bar',
            label: '소요시간 (분)',
            data: points.map((point) => (point.durationSec === null ? null : Math.round((point.durationSec / 60) * 10) / 10)),
            backgroundColor: points.map((point) => (point.success ? 'rgba(59,130,246,0.55)' : 'rgba(239,68,68,0.75)')),
            yAxisID: 'y',
          },
          {
            type: 'line',
            label: '출력 (GB)',
            data: points.map((point) => point.outputGb),
            borderColor: '#10b981',
            backgroundColor: '#10b981',
            pointRadius: 2,
            yAxisID: 'y1',
          },
          {
            type: 'line',
            label: '입력 (GB)',
            data: points.map((point) => point.inputGb),
            borderColor: '#9ca3af',
            borderDash: [6, 4],
            pointRadius: 0,
            yAxisID: 'y1',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: {
          tooltip: {
            callbacks: { afterTitle: (context) => points[context[0]?.dataIndex ?? 0]?.status ?? '' },
          },
        },
        scales: {
          y: { beginAtZero: true, position: 'left', title: { display: true, text: '분' } },
          y1: { beginAtZero: true, position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'GB' } },
        },
      },
    });
    return () => chart.destroy();
  }, [points]);
  return (
    <div className="cap-chart">
      <canvas ref={canvasRef} />
    </div>
  );
}

export function App(): ReactElement {
  const { user, loading } = useCurrentUser();
  const canUse = canSee(user, 'backup');
  const isDba = user?.role === 'DBA' || user?.role === 'SUPER_ADMIN';
  const [dbmsRows, setDbmsRows] = useState<DbmsRow[]>([]);
  const [dbmsId, setDbmsId] = useState('');
  const [view, setView] = useState<BackupView | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [trend, setTrend] = useState<BackupTrendPoint[] | null>(null);
  const [trendDays, setTrendDays] = useState(90);
  const [config, setConfig] = useState<BackupConfig | null>(null);

  useEffect(() => {
    if (!canUse) return;
    getDbmsList()
      .then(({ rows }) => {
        setDbmsRows(rows);
        const wanted = urlParam('dbms');
        if (wanted && rows.some((row) => String(row.ID) === wanted)) setDbmsId(wanted);
        else if (rows.length > 0) setDbmsId(String(rows[0].ID));
      })
      .catch(() => showToast('DBMS 목록 조회 실패', 'error'));
  }, [canUse]);

  useEffect(() => {
    if (!dbmsId) return;
    setView(null);
    setSelected(null);
    setTrend(null);
    getBackupStatus(dbmsId)
      .then((result) => {
        setView(result);
        setConfig(result.config);
      })
      .catch((error) => showToast(error instanceof Error ? error.message : '백업 현황을 불러오지 못했습니다.', 'error'));
  }, [dbmsId]);

  useEffect(() => {
    if (!dbmsId || !selected) return;
    setTrend(null);
    getBackupTrend(dbmsId, selected, trendDays)
      .then(setTrend)
      .catch((error) => showToast(error instanceof Error ? error.message : '추이를 불러오지 못했습니다.', 'error'));
  }, [dbmsId, selected, trendDays]);

  async function saveConfig(): Promise<void> {
    if (!config) return;
    try {
      await saveBackupConfig(config);
      showToast('설정을 저장했습니다. 지연 기준은 바로, 이슈 티켓은 다음 예약 점검부터 반영됩니다.');
      const result = await getBackupStatus(dbmsId);
      setView(result);
      setConfig(result.config);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '설정을 저장하지 못했습니다.', 'error');
    }
  }

  const alertHours = view?.config.alertHours ?? 48;
  const delayedCount = view?.items.filter((item) => item.delayed).length ?? 0;
  const recentRuns = trend ? [...trend].reverse().slice(0, 30) : [];
  return (
    <>
      <AppHeader active="backup" />
      <ToastHost />
      <PageHeader section="모니터링" title="백업 현황" description="DB별 RMAN 백업의 마지막 성공 시각과 소요시간·용량 추이를 확인합니다." />
      {!loading && !canUse && <p className="issues-empty">이 화면을 볼 권한이 없습니다.</p>}
      {canUse && (
        <div className="rt-panel">
          <div className="dp-row">
            <label htmlFor="bk-dbms">DBMS</label>
            <select id="bk-dbms" value={dbmsId} onChange={(e) => setDbmsId(e.target.value)}>
              {dbmsRows.map((row) => (
                <option key={row.ID} value={String(row.ID)}>
                  {row.DBNAME}
                </option>
              ))}
            </select>
            {view?.available && view.items.length > 0 && (
              <span className={delayedCount > 0 ? 'dash-bad' : 'dash-ok'}>{delayedCount > 0 ? `지연 ${delayedCount}종` : `모두 ${alertHours}시간 안에 성공`}</span>
            )}
          </div>
          <p className="oc-hint">
            예약 일일점검 때 하루 한 번 V$RMAN_BACKUP_JOB_DETAILS의 최근 1일분을 수집합니다. 백업 종류별로 마지막 성공 백업 이후 {alertHours}시간이 지나면
            지연으로 보고 이슈 티켓이 만들어지며, 다시 성공하면 자동 해결됩니다.
          </p>
          {view && !view.available && (
            <p className="pc-warning">백업 이력 테이블이 없습니다. 메타데이터 DB에 scripts/add_backup_history.sql을 실행하세요 (설치 필요).</p>
          )}
          {view?.available && view.items.length === 0 && (
            <p className="issues-empty">아직 수집된 백업 기록이 없습니다. 이 DB가 예약 점검 대상인지, RMAN 백업을 쓰는지 확인하세요.</p>
          )}
          {view?.available && view.items.length > 0 && (
            <div className="dash-grid">
              {view.items.map((item) => {
                const color = signal(item);
                return (
                  <div
                    key={item.backupType}
                    role="button"
                    tabIndex={0}
                    className={`dash-card dash-clickable dash-${color}${selected === item.backupType ? ' bk-card-selected' : ''}`}
                    onClick={() => setSelected(item.backupType)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelected(item.backupType);
                      }
                    }}
                  >
                    <div className="dash-card-head">
                      <span className={`dash-light dash-light-${color}`} />
                      <strong>{item.backupType}</strong>
                      <StatusBadge status={item.lastStatus} />
                    </div>
                    <p className={`dash-reason${item.delayed ? ' dash-bad' : ''}`}>
                      {item.delayed ? `지연 — ${formatAgo(item.hoursSinceSuccess)}` : `마지막 성공 ${formatAgo(item.hoursSinceSuccess)}`}
                    </p>
                    <dl className="dash-facts">
                      <dt>마지막 성공</dt>
                      <dd className={item.delayed ? 'dash-bad' : undefined}>{item.lastSuccessAt ?? '-'}</dd>
                      <dt>최근 실행</dt>
                      <dd>{item.lastStart}</dd>
                      <dt>소요시간</dt>
                      <dd>{formatDuration(item.lastDurationSec)}</dd>
                      <dt>출력 크기</dt>
                      <dd>{formatGb(item.lastOutputGb)}</dd>
                      {item.failed7d > 0 && (
                        <>
                          <dt>7일 내 실패</dt>
                          <dd className="dash-bad">{item.failed7d}건</dd>
                        </>
                      )}
                    </dl>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {selected && (
        <div className="rt-panel">
          <div className="rt-panel-header">
            <h3>{selected} 백업 추이</h3>
            <select aria-label="기간" value={trendDays} onChange={(e) => setTrendDays(Number(e.target.value))}>
              <option value={30}>30일</option>
              <option value={90}>90일</option>
              <option value={365}>1년</option>
            </select>
          </div>
          {!trend && <p className="oc-detail-note">읽는 중...</p>}
          {trend && trend.length === 0 && <p className="issues-empty">이 기간에 기록이 없습니다.</p>}
          {trend && trend.length > 0 && (
            <>
              <TrendChart points={trend} />
              <p className="oc-hint">막대는 소요시간이며, 빨간 막대는 실패한 작업입니다.</p>
              <table className="table oc-items-table">
                <thead>
                  <tr>
                    <th>시작</th>
                    <th>종료</th>
                    <th>상태</th>
                    <th>소요시간</th>
                    <th>입력</th>
                    <th>출력</th>
                  </tr>
                </thead>
                <tbody>
                  {recentRuns.map((run) => (
                    <tr key={run.startTime} className={run.success || run.status.startsWith('RUNNING') ? undefined : 'bk-row-failed'}>
                      <td>{run.startTime}</td>
                      <td>{run.endTime ?? '-'}</td>
                      <td>
                        <StatusBadge status={run.status} />
                      </td>
                      <td>{formatDuration(run.durationSec)}</td>
                      <td>{formatGb(run.inputGb)}</td>
                      <td>{formatGb(run.outputGb)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {trend.length > recentRuns.length && <p className="oc-hint">최근 {recentRuns.length}건만 표시합니다 (전체 {trend.length}건은 차트에 표시).</p>}
            </>
          )}
        </div>
      )}
      {canUse && isDba && view?.available && config && (
        <div className="rt-panel">
          <h3>설정</h3>
          <div className="dp-grid">
            <div>
              <label htmlFor="bk-retention">보관 기간 (일)</label>
              <input id="bk-retention" type="number" min={30} max={3650} value={config.retentionDays} onChange={(e) => setConfig({ ...config, retentionDays: Number(e.target.value) })} />
            </div>
            <div>
              <label htmlFor="bk-alert">지연 기준: 성공 백업이 N시간 동안 없으면</label>
              <input id="bk-alert" type="number" min={1} max={720} value={config.alertHours} onChange={(e) => setConfig({ ...config, alertHours: Number(e.target.value) })} />
            </div>
          </div>
          <div className="oc-actions">
            <button type="button" onClick={saveConfig}>
              저장
            </button>
          </div>
        </div>
      )}
    </>
  );
}
