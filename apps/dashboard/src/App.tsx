import { useEffect, useMemo, useState } from "react";

const rawApiBase = import.meta.env.VITE_API_BASE_URL;
const API_BASE = (typeof rawApiBase === "string" ? rawApiBase : "http://localhost:4000").replace(/\/+$/, "");
const WINDOW_DAYS = 14;

interface ProjectSummary {
  key: string;
  name: string;
  firstSeenAt: string;
  lastSeenAt: string;
  totalEvents: number;
}

interface Metrics {
  pageviews: number;
  sessions: number;
  visitors: number;
  customEvents: number;
}

interface Overview {
  project: ProjectSummary;
  windowDays: number;
  totals: Metrics;
  today: Metrics;
  yesterday: Metrics;
  change: Record<keyof Metrics, number | null>;
  topPage: string | null;
  topSource: string | null;
}

interface TrendPoint extends Metrics {
  date: string;
}

interface RankedItem {
  label: string;
  count: number;
}

interface DailyInsight {
  mode: "rules" | "llm";
  summary: string;
  whatChanged: string;
  anomaly: string | null;
  generatedAt: string;
}

async function fetchJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`);
  if (!response.ok) {
    const payload = await response.json().catch(() => ({} as Record<string, string>));
    throw new Error(payload.error || `Request failed with status ${response.status}`);
  }

  return response.json() as Promise<T>;
}

function formatCount(value: number): string {
  return new Intl.NumberFormat().format(value || 0);
}

function formatChange(value: number | null): string {
  if (value === null) return "new";
  if (value === 0) return "flat";
  return `${value > 0 ? "+" : ""}${Math.round(value)}%`;
}

function formatDate(value: string): string {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric"
  });
}

function parseTimestamp(value: string): Date {
  const isoLike = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  return new Date(isoLike);
}

function formatDateTime(value: string): string {
  const parsed = parseTimestamp(value);
  if (Number.isNaN(parsed.getTime())) {
    return "Unknown";
  }

  return parsed.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function toErrorMessage(reason: unknown, fallback: string): string {
  if (reason instanceof Error && reason.message.trim().length > 0) {
    return reason.message;
  }

  if (typeof reason === "string" && reason.trim().length > 0) {
    return reason;
  }

  return fallback;
}

function buildInsightFallback(): DailyInsight {
  return {
    mode: "rules",
    summary: "Daily summary is temporarily unavailable for this project.",
    whatChanged: "The trend chart and ranking tables are still available below while the summary endpoint is unavailable.",
    anomaly: null,
    generatedAt: new Date().toISOString()
  };
}

function StatCard({ label, value, change }: { label: string; value: number; change: number | null }) {
  return (
    <div className="stat-card">
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{formatCount(value)}</strong>
      <span className={`stat-change ${change && change > 0 ? "up" : change && change < 0 ? "down" : "flat"}`}>
        {formatChange(change)}
      </span>
    </div>
  );
}

function MetaCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <article className="meta-card">
      <span className="meta-label">{label}</span>
      <strong className="meta-value">{value}</strong>
      <span className="meta-hint">{hint}</span>
    </article>
  );
}

function TrendChart({ points }: { points: TrendPoint[] }) {
  const dimensions = { width: 720, height: 240, padding: 24 };

  const data = useMemo(() => {
    if (!points.length) return { pagePath: "", sessionPath: "" };
    const maxValue = Math.max(...points.map((point) => Math.max(point.pageviews, point.sessions, 1)));
    const makePath = (key: "pageviews" | "sessions") =>
      points
        .map((point, index) => {
          const x = dimensions.padding + (index * (dimensions.width - dimensions.padding * 2)) / Math.max(points.length - 1, 1);
          const y =
            dimensions.height -
            dimensions.padding -
            (point[key] / maxValue) * (dimensions.height - dimensions.padding * 2);
          return `${x},${y}`;
        })
        .join(" ");

    return {
      pagePath: makePath("pageviews"),
      sessionPath: makePath("sessions")
    };
  }, [points]);

  if (!points.length) {
    return <div className="empty-block">No trend data yet.</div>;
  }

  return (
    <div className="chart-wrap">
      <div className="chart-header">
        <div>
          <h3>Traffic trend</h3>
          <p>Pageviews and sessions across the last {points.length} days.</p>
        </div>
        <div className="legend">
          <span>
            <i className="legend-dot page" /> Pageviews
          </span>
          <span>
            <i className="legend-dot session" /> Sessions
          </span>
        </div>
      </div>
      <svg viewBox={`0 0 ${dimensions.width} ${dimensions.height}`} className="trend-chart" role="img" aria-label="Traffic trend chart">
        <rect x="0" y="0" width={dimensions.width} height={dimensions.height} rx="24" className="chart-bg" />
        {[0.25, 0.5, 0.75].map((marker) => (
          <line
            key={marker}
            x1={dimensions.padding}
            x2={dimensions.width - dimensions.padding}
            y1={dimensions.height - dimensions.padding - marker * (dimensions.height - dimensions.padding * 2)}
            y2={dimensions.height - dimensions.padding - marker * (dimensions.height - dimensions.padding * 2)}
            className="chart-grid"
          />
        ))}
        <polyline fill="none" stroke="var(--ink)" strokeWidth="4" points={data.pagePath} className="chart-line-page" />
        <polyline fill="none" stroke="var(--accent)" strokeWidth="4" points={data.sessionPath} className="chart-line-session" />
        {points.map((point, index) => {
          const x = dimensions.padding + (index * (dimensions.width - dimensions.padding * 2)) / Math.max(points.length - 1, 1);
          return (
            <text key={point.date} x={x} y={dimensions.height - 6} textAnchor="middle" className="chart-label">
              {formatDate(point.date)}
            </text>
          );
        })}
      </svg>
    </div>
  );
}

function RankedList({ title, items, emptyLabel }: { title: string; items: RankedItem[]; emptyLabel: string }) {
  return (
    <section className="panel list-panel">
      <div className="panel-head">
        <h3>{title}</h3>
      </div>
      {!items.length ? (
        <div className="empty-block">{emptyLabel}</div>
      ) : (
        <ol className="ranked-list">
          {items.map((item) => (
            <li key={item.label}>
              <span className="rank-label">{item.label}</span>
              <strong className="rank-value">{formatCount(item.count)}</strong>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default function App() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>("");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [trends, setTrends] = useState<TrendPoint[]>([]);
  const [pages, setPages] = useState<RankedItem[]>([]);
  const [referrers, setReferrers] = useState<RankedItem[]>([]);
  const [events, setEvents] = useState<RankedItem[]>([]);
  const [insights, setInsights] = useState<DailyInsight | null>(null);
  const [loadingProjects, setLoadingProjects] = useState<boolean>(true);
  const [loadingDashboard, setLoadingDashboard] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [lastUpdated, setLastUpdated] = useState<string>("");
  const [refreshNonce, setRefreshNonce] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoadingProjects(true);

    fetchJson<{ projects: ProjectSummary[] }>("/api/projects")
      .then((payload) => {
        if (cancelled) {
          return;
        }

        const nextProjects = payload.projects || [];
        setProjects(nextProjects);
        setSelectedProject((current) => current || nextProjects[0]?.key || "");
      })
      .catch((reason: Error) => {
        if (!cancelled) {
          setError(reason.message);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingProjects(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (!selectedProject) {
      setOverview(null);
      setTrends([]);
      setPages([]);
      setReferrers([]);
      setEvents([]);
      setInsights(null);
      setLoadingDashboard(false);
      return () => {
        cancelled = true;
      };
    }

    setLoadingDashboard(true);
    setError("");
    setOverview(null);
    setTrends([]);
    setPages([]);
    setReferrers([]);
    setEvents([]);
    setInsights(null);

    Promise.allSettled([
      fetchJson<Overview>(`/api/overview?projectKey=${encodeURIComponent(selectedProject)}&days=${WINDOW_DAYS}`),
      fetchJson<{ points: TrendPoint[] }>(`/api/trends?projectKey=${encodeURIComponent(selectedProject)}&days=${WINDOW_DAYS}`),
      fetchJson<{ items: RankedItem[] }>(`/api/pages?projectKey=${encodeURIComponent(selectedProject)}&days=${WINDOW_DAYS}`),
      fetchJson<{ items: RankedItem[] }>(`/api/referrers?projectKey=${encodeURIComponent(selectedProject)}&days=${WINDOW_DAYS}`),
      fetchJson<{ items: RankedItem[] }>(`/api/events?projectKey=${encodeURIComponent(selectedProject)}&days=${WINDOW_DAYS}`),
      fetchJson<DailyInsight>(`/api/insights/daily?projectKey=${encodeURIComponent(selectedProject)}&days=${WINDOW_DAYS}`)
    ])
      .then(([overviewResult, trendsResult, pagesResult, referrersResult, eventsResult, insightsResult]) => {
        if (cancelled) {
          return;
        }

        const issues: string[] = [];
        let loadedCore = false;

        if (overviewResult.status === "fulfilled") {
          setOverview(overviewResult.value);
          loadedCore = true;
        } else {
          issues.push(toErrorMessage(overviewResult.reason, "Could not load the project overview."));
        }

        if (trendsResult.status === "fulfilled") {
          setTrends(trendsResult.value.points || []);
        } else {
          issues.push("Trend data is unavailable right now.");
        }

        if (pagesResult.status === "fulfilled") {
          setPages(pagesResult.value.items || []);
        } else {
          issues.push("Top pages are unavailable right now.");
        }

        if (referrersResult.status === "fulfilled") {
          setReferrers(referrersResult.value.items || []);
        } else {
          issues.push("Referrers are unavailable right now.");
        }

        if (eventsResult.status === "fulfilled") {
          setEvents(eventsResult.value.items || []);
        } else {
          issues.push("Custom event rankings are unavailable right now.");
        }

        if (insightsResult.status === "fulfilled") {
          setInsights(insightsResult.value);
        } else {
          setInsights(buildInsightFallback());
          issues.push("Daily summary is unavailable. Core analytics data still loaded.");
        }

        const uniqueIssues = Array.from(new Set(issues));
        setError(uniqueIssues.slice(0, 2).join(" "));

        if (loadedCore) {
          setLastUpdated(new Date().toISOString());
        }
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(toErrorMessage(reason, "Could not load this project."));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingDashboard(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedProject, refreshNonce]);

  const showLoadingState = (loadingProjects || loadingDashboard) && !overview;

  return (
    <div className="shell">
      <header className="hero">
        <div>
          <p className="eyebrow">Self-hosted product analytics</p>
          <h1>Sygna</h1>
          <p className="hero-copy">
            Monitor pageviews, sessions, referrers, and custom events across your apps without turning this into a Google Analytics clone.
          </p>
        </div>
        <div className="hero-controls">
          {projects.length > 1 ? (
            <label>
              <span>Project</span>
              <select value={selectedProject} onChange={(event) => setSelectedProject(event.target.value)} disabled={loadingProjects || !projects.length}>
                {projects.map((project) => (
                  <option key={project.key} value={project.key}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="hero-actions">
            <div className="hero-note">Window: last {WINDOW_DAYS} days</div>
            <button
              type="button"
              className="secondary-button"
              onClick={() => setRefreshNonce((value) => value + 1)}
              disabled={!selectedProject || loadingDashboard}
            >
              {loadingDashboard ? "Refreshing..." : "Refresh"}
            </button>
          </div>
          {lastUpdated ? <div className="hero-note subtle">Last refresh {formatDateTime(lastUpdated)}</div> : null}
        </div>
      </header>

      {error ? <div className="error-banner">{error}</div> : null}

      {!projects.length && !loadingProjects ? (
        <section className="panel empty-state">
          <h2>No projects tracked yet</h2>
          <p>
            Send a few events to <code>/api/ingest</code> or run <code>npm run seed</code> to populate the dashboard.
          </p>
        </section>
      ) : null}

      {showLoadingState ? <section className="panel empty-state">Loading project analytics...</section> : null}

      {overview && !loadingDashboard ? (
        <>
          <section className="project-strip">
            <MetaCard
              label={`Pageviews in last ${overview.windowDays} days`}
              value={formatCount(overview.totals.pageviews)}
              hint={`${formatCount(overview.totals.sessions)} sessions in the same window`}
            />
            <MetaCard
              label="Custom events in window"
              value={formatCount(overview.totals.customEvents)}
              hint={`${formatCount(overview.project.totalEvents)} total events recorded`}
            />
            <MetaCard
              label="Top page"
              value={overview.topPage || "No pageviews yet"}
              hint={`Current ${overview.windowDays}-day leader`}
            />
            <MetaCard
              label="Top source"
              value={overview.topSource || "direct"}
              hint={`Last event seen ${formatDateTime(overview.project.lastSeenAt)}`}
            />
          </section>

          <main className="dashboard-grid">
            <section className="stats-grid">
              <StatCard label="Pageviews today" value={overview.today.pageviews} change={overview.change.pageviews} />
              <StatCard label="Sessions today" value={overview.today.sessions} change={overview.change.sessions} />
              <StatCard label="Visitors today" value={overview.today.visitors} change={overview.change.visitors} />
              <StatCard label="Custom events today" value={overview.today.customEvents} change={overview.change.customEvents} />
            </section>

            <section className="panel insights-panel">
              <div className="panel-head compact">
                <div>
                  <h3>Daily summary</h3>
                  <p>{insights?.mode === "llm" ? "LLM-polished" : "Rule-based"} summary layer</p>
                </div>
                {insights?.anomaly ? <span className="anomaly-chip">Anomaly</span> : null}
              </div>
              <div className="insight-grid">
                <article>
                  <h4>Summary</h4>
                  <p>{insights?.summary}</p>
                </article>
                <article>
                  <h4>What changed today?</h4>
                  <p>{insights?.whatChanged}</p>
                </article>
              </div>
              {insights?.anomaly ? <p className="anomaly-copy">{insights.anomaly}</p> : null}
            </section>

            <section className="panel chart-panel">
              <TrendChart points={trends} />
            </section>

            <div className="lists-grid">
              <RankedList title="Top pages" items={pages} emptyLabel="No pageview data yet." />
              <RankedList title="Top referrers" items={referrers} emptyLabel="No referrer data yet." />
              <RankedList title="Top custom events" items={events} emptyLabel="No custom events yet." />
            </div>
          </main>
        </>
      ) : null}
    </div>
  );
}
