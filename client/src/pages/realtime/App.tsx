import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import Chart from 'chart.js/auto';
import type { TooltipItem } from 'chart.js';
import { AppHeader } from '../../shared/components/AppHeader';
import { PageHeader } from '../../shared/components/PageHeader';
import { ToastHost } from '../../shared/components/ToastHost';
import { useTheme } from '../../shared/hooks/useTheme';
import { getDbmsList, pollSessions } from '../../shared/lib/api';
import { showToast } from '../../shared/lib/toastStore';
import type { AshExecution, BlockingSnapshot, DbmsRow, SessionRow, Unavailable } from '../../shared/lib/types';
import { colorFor, WAIT_CLASS_ORDER } from './waitClasses';
import { assignDbStyles, FALLBACK_DB_STYLE } from './dbColors';
import { DbmsPicker } from './DbmsPicker';
import { ElapsedScatter, type ElapsedPoint } from './ElapsedScatter';
import { SessionDetailModal } from './SessionDetailModal';
import { AshSelectionModal, type DetailTarget } from './AshSelectionModal';
import { BlockingPanel } from './BlockingPanel';
import { SummarySidebar } from './SummarySidebar';

// Chart.js는 번들에 포함한다 (vite.config.ts에서 별도 'chart' 청크로 분리).
// 예전처럼 CDN에서 받으면 인터넷이 안 되는 내부망에서 window.Chart가 없어 페이지 전체가 죽는다.
// 아래 타입은 이 파일에서 실제로 건드리는 필드만 좁혀서 선언한 것 — Chart.js 자체 타입은
// datasets/scales가 차트 종류별 유니언이라 그대로 쓰면 필드 접근마다 좁히기가 필요하다.
type ChartInstance = {
  data: { labels: string[]; datasets: ChartDataset[] };
  options: { scales: { x: { grid: { color: string }; ticks: { color: string } }; y: { grid: { color: string }; ticks: { color: string }; suggestedMax: number } } };
  update: (mode?: 'none') => void;
  destroy: () => void;
};

type ChartDataset = {
  label: string;
  data: (number | null)[];
  hidden: boolean;
  borderColor?: string;
  backgroundColor?: string;
  borderDash?: number[];
  borderWidth?: number;
  pointRadius?: number;
  pointHoverRadius?: number;
  tension?: number;
  fill?: boolean;
};

const POLL_INTERVAL_MS = 2000;
const MAX_SAMPLES = 60; // 2초 * 60 = 최근 2분
// 비교 차트에 동시에 겹쳐 그릴 수 있는 DB 수 (dbColors.ts 팔레트 크기와 같다 — 이 안에서는 색이 안 겹침).
const MAX_SELECTED = 10;

// SQL 경과시간 산점도에서 고를 수 있는 표시 구간. 실행 기록은 가장 긴 구간만큼만 보관한다
// (서버도 화면을 처음 열 때 최근 10분치를 준다).
const SCATTER_WINDOWS = [
  { label: '2분', ms: 2 * 60 * 1000 },
  { label: '5분', ms: 5 * 60 * 1000 },
  { label: '10분', ms: 10 * 60 * 1000 },
];
const SCATTER_KEEP_SEC = SCATTER_WINDOWS[SCATTER_WINDOWS.length - 1].ms / 1000;
// 다음 폴링 때 since를 "이번 DB 시각 - 이만큼"으로 잡아, 폴링 사이 경계에 걸린 샘플을 놓치지 않게 겹쳐 조회한다.
const ASH_OVERLAP_SEC = 5;

// 'YYYY-MM-DD HH24:MI:SS'(DB 시각) 문자열 ↔ 숫자. 시간대 변환 없이 숫자 그대로 다룬다
// (DB 시각과 브라우저 시각의 차이는 폴링마다 offset으로 따로 맞춘다).
function dbTimeToMs(value: string): number {
  const [date, time] = value.split(' ');
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi, se] = time.split(':').map(Number);
  return Date.UTC(y, mo - 1, d, h, mi, se);
}

function shiftDbTime(value: string, seconds: number): string {
  return new Date(dbTimeToMs(value) + seconds * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

// 세션 목록 "ACTIVE만 보기" 토글, 비교할 DB 선택, 포커스 DB는 브라우저에 기억해 둔다 (다음에 열어도 유지).
// 저장소를 못 쓰는 환경(사생활 보호 모드 등)이면 그냥 기본값으로 동작한다.
const ACTIVE_ONLY_KEY = 'rt.sessions.activeOnly';
const SELECTED_KEY = 'rt.dbms.selected';
const FOCUS_KEY = 'rt.dbms.focus';

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 저장 못 해도 이번 화면에서는 그대로 동작하므로 무시한다.
  }
}

function readActiveOnly(): boolean {
  return readStorage(ACTIVE_ONLY_KEY) === 'Y';
}

function writeActiveOnly(value: boolean): void {
  writeStorage(ACTIVE_ONLY_KEY, value ? 'Y' : 'N');
}

function readSelectedIds(): string[] | null {
  const raw = readStorage(SELECTED_KEY);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : null;
  } catch {
    return null;
  }
}

function executionKey(sid: number, serial: number, sqlId: string | null, sqlExecId: number | null): string {
  return `${sid}/${serial}/${sqlId}/${sqlExecId}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface HistorySample {
  time: Date; // 폴링 회차(tick) 시각 — 같은 회차의 모든 DB가 같은 Date를 공유해 차트 x축이 맞는다
  counts: Record<string, number>;
  total: number;
}

function buildChartOptions(theme: 'light' | 'dark', hideZeroInTooltip: boolean) {
  const gridColor = theme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';
  const tickColor = theme === 'dark' ? '#9ca3af' : '#6b7280';
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 250 },
    interaction: { mode: 'index' as const, intersect: false },
    scales: {
      x: {
        grid: { color: gridColor },
        ticks: { color: tickColor, maxRotation: 0, autoSkip: true, maxTicksLimit: 8, font: { size: 10 } },
      },
      y: {
        beginAtZero: true,
        grid: { color: gridColor },
        ticks: { color: tickColor, precision: 0, font: { size: 10 } },
      },
    },
    plugins: {
      legend: { display: false }, // 차트 밖의 HTML 범례를 씀
      tooltip: {
        callbacks: {
          // null을 돌리면 툴팁에서 숨긴다. Chart.js는 undefined일 때만 기본 라벨로 대체하고
          // null은 그대로 쓰지만, 타입 선언에는 null이 빠져 있어 캐스팅한다.
          // wait class 차트는 0인 항목을, DB 비교 차트는 값이 없는(조회 실패/미선택) 항목만 숨긴다.
          label: ((ctx: TooltipItem<'line'>) => {
            const y = ctx.parsed.y;
            if (y === null || y === undefined) return null;
            if (hideZeroInTooltip && y <= 0) return null;
            return `${ctx.dataset.label}: ${y}`;
          }) as (ctx: TooltipItem<'line'>) => string,
        },
      },
    },
  };
}

function applyTheme(chart: ChartInstance | null, theme: 'light' | 'dark'): void {
  if (!chart) return;
  const opts = buildChartOptions(theme, true);
  chart.options.scales.x.grid.color = opts.scales.x.grid.color;
  chart.options.scales.x.ticks.color = opts.scales.x.ticks.color;
  chart.options.scales.y.grid.color = opts.scales.y.grid.color;
  chart.options.scales.y.ticks.color = opts.scales.y.ticks.color;
  chart.update('none');
}

// public/realtimeMonitoring.html 포팅. 여러 DB를 동시에 폴링해 활성 세션 수를 비교하고,
// 세션 단위 상세(구성/추이/산점도/세션 목록/블로킹/상세 창)는 "포커스 DB" 하나 기준으로 보여준다.
export function App(): ReactElement {
  const { theme } = useTheme();
  const [dbmsRows, setDbmsRows] = useState<DbmsRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [focusId, setFocusId] = useState('');
  const [polling, setPolling] = useState(false);
  const [statusLive, setStatusLive] = useState(false);
  const [dbErrors, setDbErrors] = useState<Record<string, string>>({});
  const [latestTotals, setLatestTotals] = useState<Record<string, number>>({});
  const [nowCounts, setNowCounts] = useState<Record<string, number>>({});
  const [activeTotal, setActiveTotal] = useState<number | null>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [elapsedPoints, setElapsedPoints] = useState<ElapsedPoint[]>([]);
  const [scatterWindowMs, setScatterWindowMs] = useState(SCATTER_WINDOWS[1].ms);
  const [logScale, setLogScale] = useState(false);
  const [ashUnavailable, setAshUnavailable] = useState<string | null>(null);
  const [activeOnly, setActiveOnly] = useState(readActiveOnly);
  const [detailTarget, setDetailTarget] = useState<DetailTarget | null>(null);
  const [selection, setSelection] = useState<AshExecution[] | null>(null);
  const [blocking, setBlocking] = useState<BlockingSnapshot | Unavailable | null>(null);
  const [recentTotals, setRecentTotals] = useState<number[]>([]);

  const waitCanvasRef = useRef<HTMLCanvasElement>(null);
  const waitChartRef = useRef<ChartInstance | null>(null);
  const compareCanvasRef = useRef<HTMLCanvasElement>(null);
  const compareChartRef = useRef<ChartInstance | null>(null);
  // 비교 차트 datasets[i]가 어느 DB인지 (등록된 전체 DB를 하나씩, 선택 해제된 DB는 hidden).
  const compareIdsRef = useRef<string[]>([]);
  // DB별 rolling history (최근 MAX_SAMPLES개). 폴링 회차 시각 목록은 tickTimesRef에 따로 둔다.
  const historyRef = useRef(new Map<string, HistorySample[]>());
  const tickTimesRef = useRef<Date[]>([]);
  // 산점도용 SQL 실행 기록 (ASH, 포커스 DB만). 같은 실행이 다음 폴링에 다시 오면 최신 값으로 덮어쓴다.
  const executionsRef = useRef(new Map<string, AshExecution>());
  // ASH since는 DB마다 따로: 포커스가 아닌 DB도 두 번째 폴링부터는 최근 몇 초치만 받게 해 부하를 줄인다.
  const ashSinceRef = useRef(new Map<string, string>());
  // 응답이 늦는 DB(연결 지연 등)에 2초마다 요청이 쌓이지 않도록, 진행 중인 DB는 그 회차를 건너뛴다.
  // 단, 진행 중인 요청이 즉시 조회(catchUp — 지난 회차 채우기)면 건너뛰지 않고 끝난 뒤 이어서 조회한다
  // (건너뛰면 새 회차가 비어 체크를 다시 켜거나 포커스를 바꾼 자리에서 선이 끊긴다).
  const inFlightRef = useRef(new Map<string, { catchUp: boolean; done: Promise<void> }>());
  // 포커스가 바뀌면 증가 — 바뀌기 전에 보낸 요청의 응답이 새 포커스 화면을 덮어쓰지 않게 한다.
  const focusGenRef = useRef(0);
  const focusRef = useRef(focusId);
  const selectedRef = useRef(selectedIds);
  const pollingRef = useRef(polling);
  focusRef.current = focusId;
  selectedRef.current = selectedIds;
  pollingRef.current = polling;

  const dbStyles = useMemo(() => assignDbStyles(dbmsRows.map((row) => String(row.ID))), [dbmsRows]);
  const dbNameOf = (id: string): string => dbmsRows.find((row) => String(row.ID) === id)?.DBNAME ?? id;
  // 선택된 DB를 등록 목록 순서대로 (포커스 드롭다운/범례 표시 순서).
  const selectedRows = dbmsRows.filter((row) => selectedIds.includes(String(row.ID)));

  // tick 축에 맞춰 한 DB의 history를 값 배열로 편다. 그 회차에 샘플이 없으면(조회 실패/건너뜀/미선택) null → 선이 끊긴다.
  function alignToTicks(id: string, pick: (sample: HistorySample) => number): (number | null)[] {
    const byTime = new Map((historyRef.current.get(id) ?? []).map((h) => [h.time.getTime(), h]));
    return tickTimesRef.current.map((t) => {
      const sample = byTime.get(t.getTime());
      return sample ? pick(sample) : null;
    });
  }

  function updateCharts(): void {
    const labels = tickTimesRef.current.map((t) => t.toLocaleTimeString('ko-KR', { hour12: false }));

    const waitChart = waitChartRef.current;
    if (waitChart) {
      const focus = focusRef.current;
      waitChart.data.labels = labels;
      waitChart.data.datasets.forEach((ds) => {
        const values = alignToTicks(focus, (h) => h.counts[ds.label] || 0);
        ds.data = values;
        ds.hidden = !values.some((v) => (v ?? 0) > 0);
      });
      const totals = alignToTicks(focus, (h) => h.total);
      waitChart.options.scales.y.suggestedMax = Math.max(5, ...totals.map((v) => v ?? 0));
      waitChart.update(labels.length <= 1 ? 'none' : undefined);
    }

    const compareChart = compareChartRef.current;
    if (compareChart) {
      const selected = new Set(selectedRef.current);
      let max = 5;
      compareChart.data.labels = labels;
      compareChart.data.datasets.forEach((ds, index) => {
        const id = compareIdsRef.current[index];
        const values = alignToTicks(id, (h) => h.total);
        ds.data = values;
        // 체크 해제한 DB는 데이터셋을 빼지 않고 hidden으로만 감춘다 (다시 켜면 쌓아 둔 추이가 그대로 보임).
        ds.hidden = !selected.has(id);
        if (!ds.hidden) max = Math.max(max, ...values.map((v) => v ?? 0));
      });
      compareChart.options.scales.y.suggestedMax = max;
      compareChart.update(labels.length <= 1 ? 'none' : undefined);
    }
  }

  // 차트는 마운트 시 한 번만 만들고, 언마운트 시 정리한다.
  useEffect(() => {
    if (!waitCanvasRef.current || !compareCanvasRef.current) return;
    const waitChart = new Chart(waitCanvasRef.current, {
      type: 'line',
      data: {
        labels: [],
        datasets: WAIT_CLASS_ORDER.map((cls) => ({
          label: cls,
          data: [],
          borderColor: colorFor(cls),
          backgroundColor: colorFor(cls) + '26',
          borderWidth: 2,
          pointRadius: 0,
          pointHoverRadius: 3,
          tension: 0.35,
          fill: true,
          hidden: true,
        })),
      },
      options: buildChartOptions(theme, true),
    });
    // 비교 차트의 데이터셋은 DB 목록을 받은 뒤 아래 effect에서 채운다.
    const compareChart = new Chart(compareCanvasRef.current, {
      type: 'line',
      data: { labels: [], datasets: [] },
      options: buildChartOptions(theme, false),
    });
    waitChartRef.current = waitChart as unknown as ChartInstance;
    compareChartRef.current = compareChart as unknown as ChartInstance;
    return () => {
      waitChart.destroy();
      compareChart.destroy();
      waitChartRef.current = null;
      compareChartRef.current = null;
    };
    // 최초 1회만 생성 — 테마 변경 반영은 아래 별도 effect가 담당한다.
  }, []);

  // 등록된 DB 하나당 비교 차트 데이터셋 하나 (색은 dbColors.ts에서 DB ID 기준으로 고정 배정).
  useEffect(() => {
    const chart = compareChartRef.current;
    if (!chart) return;
    compareIdsRef.current = dbmsRows.map((row) => String(row.ID));
    chart.data.datasets = dbmsRows.map((row) => {
      const style = dbStyles.get(String(row.ID)) ?? FALLBACK_DB_STYLE;
      return {
        label: row.DBNAME,
        data: [],
        borderColor: style.color,
        backgroundColor: style.color,
        borderDash: style.dash,
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 3,
        tension: 0.35,
        fill: false,
        hidden: true,
      };
    });
    updateCharts();
  }, [dbmsRows, dbStyles]);

  // 원본은 차트 생성 시점의 테마를 한 번만 읽어 고정해서, 다크모드를 나중에 토글하면
  // 새로고침 전까지 격자/눈금 색이 안 바뀌는 한계가 있었다. useTheme가 반응형이므로
  // 테마가 바뀔 때마다 옵션을 갱신해 즉시 반영한다(원본 대비 개선).
  useEffect(() => {
    applyTheme(waitChartRef.current, theme);
    applyTheme(compareChartRef.current, theme);
  }, [theme]);

  useEffect(() => {
    getDbmsList()
      .then(({ rows }) => {
        setDbmsRows(rows);
        const validIds = rows.map((row) => String(row.ID));
        const stored = readSelectedIds()?.filter((id) => validIds.includes(id)).slice(0, MAX_SELECTED) ?? [];
        // 기억해 둔 선택이 없으면(처음 열었거나, 기억한 DB가 다 삭제됨) 앞의 2개만 골라 둔다.
        const initial = stored.length > 0 ? stored : validIds.slice(0, 2);
        setSelectedIds(initial);
        const storedFocus = readStorage(FOCUS_KEY);
        setFocusId(storedFocus && initial.includes(storedFocus) ? storedFocus : (initial[0] ?? ''));
        if (initial.length > 0) setPolling(true);
      })
      .catch((error) => {
        console.error('DBMS 목록 조회 실패:', error);
        showToast('DBMS 목록 조회 실패', 'error');
      });
  }, []);

  // 포커스 DB를 바꾸면 그 DB 기준의 상세 화면을 비운다. 추이 히스토리는 DB별로 계속 쌓고 있으므로
  // 비우지 않고 새 포커스의 것을 그대로 보여준다. 산점도는 새 포커스의 최근 10분 ASH부터 다시 받는다.
  useEffect(() => {
    focusGenRef.current += 1;
    executionsRef.current = new Map();
    ashSinceRef.current.delete(focusId);
    setElapsedPoints([]);
    setAshUnavailable(null);
    setSessions([]);
    setBlocking(null);
    setNowCounts({});
    setActiveTotal(null);
    setRecentTotals((historyRef.current.get(focusId) ?? []).map((h) => h.total));
    setDetailTarget(null);
    setSelection(null);
    if (focusId) writeStorage(FOCUS_KEY, focusId);
    updateCharts();
    // 다음 회차(최대 2초)를 기다리지 않고 새 포커스의 세션/블로킹/ASH를 바로 받아온다.
    if (focusId) catchUp([focusId], true);
  }, [focusId]);

  // 체크박스를 켜고 끄면 비교 차트의 hidden을 바로 갱신하고, 새로 켠 DB는 바로 한 번 조회해 마지막 회차를 채운다.
  useEffect(() => {
    updateCharts();
    catchUp(selectedIds, false);
  }, [selectedIds]);

  // ASH에서 받은 실행 기록을 합치고, "끝난 실행"만 점으로 만든다.
  // 아직 V$SESSION에서 같은 실행(SQL_EXEC_ID)이 돌고 있으면 걸린 시간이 확정되지 않았으므로 찍지 않는다.
  function mergeExecutions(rows: AshExecution[], fetched: SessionRow[], dbNow: string): void {
    const executions = executionsRef.current;
    rows.forEach((row) => executions.set(executionKey(row.sid, row.serial, row.sqlId, row.sqlExecId), row));
    const oldest = shiftDbTime(dbNow, -SCATTER_KEEP_SEC);
    executions.forEach((row, key) => {
      if (row.lastSample < oldest) executions.delete(key);
    });

    const running = new Set(
      fetched
        .filter((session) => session.status === 'ACTIVE' && session.sqlExecId !== null)
        .map((session) => executionKey(session.sid, session.serial, session.sqlId, session.sqlExecId))
    );
    // DB 시각을 브라우저 시각 축으로 옮기는 보정값 (두 시계의 시간대/오차를 한 번에 흡수).
    const offset = Date.now() - dbTimeToMs(dbNow);
    const points: ElapsedPoint[] = [];
    executions.forEach((row, key) => {
      if (running.has(key) || row.maxElapsedSec === null) return;
      points.push({ x: dbTimeToMs(row.lastSample) + offset, y: row.maxElapsedSec, elapsedSec: row.maxElapsedSec, execution: row });
    });
    setElapsedPoints(points);
  }

  // DB 하나 폴링. 실패해도 throw하지 않고 그 DB만 에러 상태로 표시한다 (다른 DB 폴링은 계속).
  async function pollDb(id: string, tickTime: Date, catchUp = false): Promise<void> {
    for (let running = inFlightRef.current.get(id); running; running = inFlightRef.current.get(id)) {
      if (catchUp || !running.catchUp) return;
      await running.done;
      if (!selectedRef.current.includes(id)) return; // 기다리는 사이 체크 해제됐으면 조회하지 않는다
    }
    let finish = (): void => {};
    inFlightRef.current.set(id, { catchUp, done: new Promise<void>((resolve) => (finish = resolve)) });
    const gen = focusGenRef.current;
    try {
      const { sessions: fetched, dbNow, executions, blocking: fetchedBlocking } = await pollSessions(id, ashSinceRef.current.get(id) ?? null);
      const isFocus = id === focusRef.current && gen === focusGenRef.current;

      const counts: Record<string, number> = {};
      let total = 0;
      fetched.forEach((s) => {
        if (s.waitClass === 'IDLE') return;
        counts[s.waitClass] = (counts[s.waitClass] || 0) + 1;
        total += 1;
      });
      // 같은 회차를 다시 조회한 경우(포커스 전환 직후 즉시 조회 등)는 그 회차 샘플을 새 값으로 바꾼다.
      const prevHistory = (historyRef.current.get(id) ?? []).filter((h) => h.time !== tickTime);
      const history = [...prevHistory, { time: tickTime, counts, total }].slice(-MAX_SAMPLES);
      historyRef.current.set(id, history);

      setLatestTotals((prev) => ({ ...prev, [id]: total }));
      setDbErrors((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setStatusLive(true);

      // 포커스가 바뀌는 사이에 보낸 요청이면 since를 건드리지 않는다 (새 포커스의 10분치 첫 조회를 지키기 위해).
      if (gen !== focusGenRef.current) return;
      if (!('unavailable' in executions)) ashSinceRef.current.set(id, shiftDbTime(dbNow, -ASH_OVERLAP_SEC));
      if (!isFocus) return;

      if ('unavailable' in executions) {
        setAshUnavailable(executions.unavailable);
      } else {
        setAshUnavailable(null);
        mergeExecutions(executions, fetched, dbNow);
      }
      setRecentTotals(history.map((h) => h.total));
      setNowCounts(counts);
      setActiveTotal(total);
      setSessions(fetched);
      setBlocking(fetchedBlocking ?? null);
    } catch (error) {
      console.error(`실시간 세션 조회 실패 (DBMS ${id}):`, error);
      // 그 사이 체크 해제된 DB면 에러를 남기지 않는다.
      if (selectedRef.current.includes(id)) setDbErrors((prev) => ({ ...prev, [id]: errorMessage(error) }));
    } finally {
      inFlightRef.current.delete(id);
      finish();
    }
  }

  // 한 회차: 그 시점에 선택돼 있는 DB 전체를 병렬로 조회한다 (선택 목록은 ref로 읽어 interval을 다시 만들 필요가 없게).
  async function pollAll(): Promise<void> {
    const ids = selectedRef.current;
    if (ids.length === 0) return;
    const tickTime = new Date();
    tickTimesRef.current = [...tickTimesRef.current, tickTime].slice(-MAX_SAMPLES);
    await Promise.all(ids.map((id) => pollDb(id, tickTime)));
    updateCharts();
  }

  // 회차 사이에 새로 켠 DB(또는 새 포커스, force)를 바로 조회해 마지막 회차 칸에 채운다.
  // 새 회차를 따로 만들지 않으므로 체크박스를 빠르게 여러 번 눌러도 x축 간격이 2초로 유지된다.
  function catchUp(ids: string[], force: boolean): void {
    const lastTick = tickTimesRef.current[tickTimesRef.current.length - 1];
    if (!pollingRef.current || !lastTick) return; // 아직 첫 회차 전이면 interval의 첫 조회가 처리한다
    const targets = force ? ids : ids.filter((id) => !(historyRef.current.get(id) ?? []).some((h) => h.time === lastTick));
    if (targets.length === 0) return;
    Promise.all(targets.map((id) => pollDb(id, lastTick, true))).then(updateCharts);
  }

  // 폴링 주기 관리 — interval은 polling on/off에만 묶는다. 선택/포커스가 바뀔 때마다 interval을
  // 다시 만들면 즉시 조회 회차가 몰려 생기고, 그때 아직 응답 중인 DB는 건너뛰어 차트가 끊긴다.
  const hasSelection = selectedIds.length > 0;
  useEffect(() => {
    if (!polling || !hasSelection) return;
    pollAll();
    const timer = setInterval(pollAll, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [polling, hasSelection]);

  // 실행 하나의 상세 창: 그 실행이 돈 구간(시작 ~ 마지막 샘플)의 ASH와 그 SQL을 본다.
  function openExecutionDetail(execution: AshExecution): void {
    setDetailTarget({
      sid: execution.sid,
      serial: execution.serial,
      sqlId: execution.sqlId,
      range: { from: execution.sqlExecStart ?? execution.firstSample, to: shiftDbTime(execution.lastSample, 1) },
    });
  }

  function toggleDb(id: string, checked: boolean): void {
    let next: string[];
    if (checked) {
      if (selectedIds.includes(id)) return;
      if (selectedIds.length >= MAX_SELECTED) {
        showToast(`비교 차트가 복잡해지지 않도록 DB는 최대 ${MAX_SELECTED}개까지 선택할 수 있습니다. 다른 DB를 먼저 해제하세요.`, 'error');
        return;
      }
      next = [...selectedIds, id];
    } else {
      next = selectedIds.filter((v) => v !== id);
      setDbErrors((prev) => {
        if (!(id in prev)) return prev;
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    }
    setSelectedIds(next);
    writeStorage(SELECTED_KEY, JSON.stringify(next));
    if (!next.includes(focusId)) setFocusId(next[0] ?? '');
    if (next.length === 0) setStatusLive(false);
  }

  function togglePolling(): void {
    if (!polling && selectedIds.length === 0) {
      showToast('DBMS를 먼저 선택하세요', 'error');
      return;
    }
    if (polling) {
      setPolling(false);
      setStatusLive(false);
    } else {
      setPolling(true);
    }
  }

  const failedCount = selectedIds.filter((id) => dbErrors[id]).length;
  let statusText: string;
  if (selectedIds.length === 0) statusText = 'DBMS를 선택하세요';
  else if (!polling) statusText = '일시정지됨';
  else if (failedCount === selectedIds.length) statusText = '조회 실패';
  else if (statusLive) statusText = failedCount > 0 ? `실시간 갱신 중 · ${failedCount}개 DB 조회 실패` : '실시간 갱신 중';
  else statusText = '연결 중…';
  const live = polling && statusLive && failedCount < selectedIds.length;
  const focusError = focusId ? dbErrors[focusId] : undefined;

  const activeSessionCount = sessions.filter((s) => s.status === 'ACTIVE').length;
  const sortedSessions = sessions
    .filter((s) => !activeOnly || s.status === 'ACTIVE')
    .sort((a, b) => {
      if (a.status === b.status) return a.sid - b.sid;
      return a.status === 'ACTIVE' ? -1 : 1;
    });

  function toggleActiveOnly(value: boolean): void {
    setActiveOnly(value);
    writeActiveOnly(value);
  }
  const hasActiveSegments = Object.keys(nowCounts).length > 0;

  return (
    <>
      <AppHeader active="realtime" />
      <ToastHost />

      <PageHeader
        section="모니터링"
        title="실시간 모니터링"
        description="선택한 DB들의 Active Session 추이를 겹쳐 비교하고, 포커스 DB의 대기 이벤트·세션·블로킹을 자동 갱신으로 지켜봅니다."
      />

      <div className="rt-layout">
        <div className="rt-toolbar">
          <span style={{ margin: 0 }}>DBMS:</span>
          <DbmsPicker rows={dbmsRows} selectedIds={selectedIds} styles={dbStyles} errors={dbErrors} onToggle={toggleDb} />
          <label htmlFor="rt-focus-select" style={{ margin: 0 }}>
            포커스:
          </label>
          <select id="rt-focus-select" value={focusId} disabled={selectedRows.length === 0} onChange={(e) => setFocusId(e.target.value)}>
            {selectedRows.length === 0 && <option value="">선택된 DB 없음</option>}
            {selectedRows.map((row) => (
              <option key={String(row.ID)} value={String(row.ID)}>
                {row.DBNAME} ({row.IP}:{String(row.PORT)}/{row.SID})
              </option>
            ))}
          </select>
          <button type="button" className="btn-secondary" id="rt-toggle-btn" onClick={togglePolling}>
            {polling ? '일시정지' : '재개'}
          </button>
          <span>
            <span className={`rt-status-dot${live ? ' live' : ''}`} />
            <span>{statusText}</span>
          </span>
          <span className="rt-total">Active Sessions: {activeTotal ?? '-'}</span>
        </div>

        <SummarySidebar
          sessions={sessions}
          blocking={blocking}
          recentTotals={recentTotals}
          onOpenSession={(sid, serial) => setDetailTarget({ sid, serial, sqlId: null, range: null })}
        />

        <div className="rt-main">
          <div className="rt-panel">
            <h3>DB별 Active Session 비교 (2초 간격, 최근 {MAX_SAMPLES}개 샘플)</h3>
            <div className="aas-legend rt-db-legend">
              {selectedRows.map((row) => {
                const id = String(row.ID);
                const style = dbStyles.get(id) ?? FALLBACK_DB_STYLE;
                const error = dbErrors[id];
                return (
                  <button
                    key={id}
                    type="button"
                    className={`rt-db-chip${id === focusId ? ' focus' : ''}${error ? ' error' : ''}`}
                    title={error ? `조회 실패: ${error}` : '클릭하면 이 DB를 포커스로'}
                    onClick={() => setFocusId(id)}
                  >
                    <span
                      className="legend-swatch"
                      style={
                        style.dash.length > 0
                          ? { background: `repeating-linear-gradient(90deg, ${style.color} 0 4px, transparent 4px 6px)` }
                          : { backgroundColor: style.color }
                      }
                    />
                    {row.DBNAME}
                    <strong>{error ? '조회 실패' : (latestTotals[id] ?? '-')}</strong>
                  </button>
                );
              })}
              {selectedRows.length === 0 && <span>비교할 DB를 선택하세요.</span>}
            </div>
            <div className="aas-chart">
              <canvas ref={compareCanvasRef} />
            </div>
          </div>

          {focusError && (
            <p className="pc-warning" style={{ margin: 0 }}>
              포커스 DB({dbNameOf(focusId)}) 조회 실패: {focusError}. 아래 상세 정보는 마지막으로 받은 값이 아닌 빈 상태일 수 있습니다.
            </p>
          )}

          <div className="rt-panel">
            <h3>현재 Active Session 구성 (Wait Class) — {focusId ? dbNameOf(focusId) : '-'}</h3>
            {hasActiveSegments && (
              <div className="aas-now">
                {WAIT_CLASS_ORDER.filter((cls) => nowCounts[cls]).map((cls) => (
                  <div
                    key={cls}
                    style={{ flex: `${nowCounts[cls]} 0 0`, backgroundColor: colorFor(cls) }}
                    title={`${cls}: ${nowCounts[cls]}`}
                  />
                ))}
              </div>
            )}
            {activeTotal === 0 && <p className="aas-now-empty">활성 세션이 없습니다.</p>}
            <div className="aas-legend">
              {WAIT_CLASS_ORDER.map((cls) => (
                <span key={cls}>
                  <span className="legend-swatch" style={{ backgroundColor: colorFor(cls) }} />
                  {cls}
                </span>
              ))}
            </div>
          </div>

          <div className="rt-panel">
            <h3>
              최근 추이 — {focusId ? dbNameOf(focusId) : '-'} (Wait Class별, 2초 간격, 최근 {MAX_SAMPLES}개 샘플)
            </h3>
            <div className="aas-chart">
              <canvas ref={waitCanvasRef} />
            </div>
          </div>

          <div className="rt-panel">
            <div className="rt-panel-header">
              <h3>SQL 경과 시간 (Active Session)</h3>
              <div className="rt-panel-controls">
                <div className="status-tabs">
                  {SCATTER_WINDOWS.map((option) => (
                    <button
                      key={option.ms}
                      type="button"
                      className={`status-tab${scatterWindowMs === option.ms ? ' status-tab-active' : ''}`}
                      onClick={() => setScatterWindowMs(option.ms)}
                    >
                      최근 {option.label}
                    </button>
                  ))}
                </div>
                <label className="oc-check">
                  <input type="checkbox" checked={logScale} onChange={(e) => setLogScale(e.target.checked)} />
                  로그 스케일
                </label>
              </div>
            </div>
            {ashUnavailable && (
              <p className="pc-warning">
                ASH를 조회하지 못해 이 그래프를 그릴 수 없습니다 ({ashUnavailable}). 접속 계정의 V$ACTIVE_SESSION_HISTORY 조회
                권한과 Diagnostics Pack 사용 여부를 확인하세요. 위의 세션 목록/추이 그래프는 그대로 동작합니다.
              </p>
            )}
            <div className="aas-chart rt-scatter">
              <ElapsedScatter
                points={elapsedPoints}
                windowMs={scatterWindowMs}
                logScale={logScale}
                theme={theme}
                onPick={(point) => openExecutionDetail(point.execution)}
                onSelect={(points) => setSelection(points.map((point) => point.execution))}
              />
            </div>
            <p className="rt-hint">
              점 하나가 끝난 SQL 실행 하나입니다 (ASH 기준): 가로는 끝난 시각, 세로는 걸린 시간, 색은 그 실행의 주요 wait class.
              점을 누르면 그 실행의 상세를, <strong>드래그로 영역을 고르면</strong> 그 안의 실행 목록을 보여줍니다. 1초보다 짧게 끝난
              실행은 ASH 샘플에 안 잡힐 수 있습니다.
            </p>
          </div>

          <BlockingPanel
            dbmsId={focusId}
            dbname={dbmsRows.find((row) => String(row.ID) === focusId)?.DBNAME ?? ''}
            blocking={blocking}
            onOpenDetail={(sid, serial) => setDetailTarget({ sid, serial, sqlId: null, range: null })}
          />

          <div className="rt-panel">
            <div className="rt-panel-header">
              <h3>
                세션 목록{' '}
                <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(더블클릭하면 세션 상세 / SQL)</span>
              </h3>
              <div className="rt-panel-controls">
                <div className="status-tabs" role="group" aria-label="세션 목록 표시 범위">
                  <button
                    type="button"
                    className={`status-tab${activeOnly ? '' : ' status-tab-active'}`}
                    onClick={() => toggleActiveOnly(false)}
                  >
                    전체 {sessions.length}
                  </button>
                  <button
                    type="button"
                    className={`status-tab${activeOnly ? ' status-tab-active' : ''}`}
                    onClick={() => toggleActiveOnly(true)}
                  >
                    ACTIVE만 {activeSessionCount}
                  </button>
                </div>
              </div>
            </div>
            <table id="rt-session-table" className="table" style={{ width: '100%', maxWidth: 'none', margin: 0 }}>
              <thead>
                <tr>
                  <th>SID</th>
                  <th>SERIAL#</th>
                  <th>USERNAME</th>
                  <th>STATUS</th>
                  <th>WAIT CLASS</th>
                  <th>EVENT</th>
                  <th>SQL_ID</th>
                  <th>PROGRAM</th>
                  <th>MACHINE</th>
                  <th>LOGON_TIME</th>
                  <th>LAST_CALL_ET(초)</th>
                </tr>
              </thead>
              <tbody>
                {sortedSessions.map((s) => (
                  <tr
                    key={s.sid}
                    className="rt-session-row"
                    title="더블클릭하면 세션 상세 / SQL 전문을 봅니다"
                    onDoubleClick={() => setDetailTarget({ sid: s.sid, serial: s.serial, sqlId: null, range: null })}
                  >
                    <td>{s.sid}</td>
                    <td>{s.serial}</td>
                    <td>{s.username}</td>
                    <td>{s.status}</td>
                    <td>
                      <span className="wait-badge" style={{ backgroundColor: colorFor(s.waitClass) }}>
                        {s.waitClass}
                      </span>
                    </td>
                    <td>{s.event ?? ''}</td>
                    <td>{s.sqlId ?? ''}</td>
                    <td>{s.program ?? ''}</td>
                    <td>{s.machine ?? ''}</td>
                    <td>{s.logonTime ?? ''}</td>
                    <td>{s.lastCallEt ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {sessions.length === 0 && <p className="issues-empty">세션 정보가 없습니다.</p>}
            {sessions.length > 0 && sortedSessions.length === 0 && <p className="issues-empty">지금 ACTIVE 세션이 없습니다.</p>}
          </div>
        </div>
      </div>

      <AshSelectionModal
        executions={selection}
        hidden={detailTarget !== null}
        onClose={() => setSelection(null)}
        onOpenDetail={openExecutionDetail}
      />
      <SessionDetailModal dbmsId={focusId} target={detailTarget} onClose={() => setDetailTarget(null)} />
    </>
  );
}
