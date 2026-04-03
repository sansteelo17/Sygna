import { getDb } from "./db.js";

const MS_IN_DAY = 24 * 60 * 60 * 1000;
const MAX_BATCH_SIZE = 100;
const MAX_PROJECT_KEY_LENGTH = 64;
const MAX_PROJECT_NAME_LENGTH = 80;
const MAX_EVENT_NAME_LENGTH = 80;
const MAX_PATH_LENGTH = 1024;
const MAX_URL_LENGTH = 2048;
const MAX_SOURCE_LENGTH = 120;
const MAX_ID_LENGTH = 160;
const MAX_USER_AGENT_LENGTH = 512;
const PROJECT_KEY_PATTERN = /^[a-z0-9][a-z0-9_-]*$/i;

type HeaderMap = Record<string, unknown>;

type RawEvent = Record<string, unknown>;

export interface ProjectSummary {
  key: string;
  name: string;
  firstSeenAt: string;
  lastSeenAt: string;
  totalEvents: number;
}

export interface Metrics {
  pageviews: number;
  sessions: number;
  visitors: number;
  customEvents: number;
}

export interface Overview {
  project: ProjectSummary;
  windowDays: number;
  totals: Metrics;
  today: Metrics;
  yesterday: Metrics;
  change: Record<keyof Metrics, number | null>;
  topPage: string | null;
  topSource: string | null;
}

export interface TrendPoint extends Metrics {
  date: string;
}

export interface RankedItem {
  label: string;
  count: number;
}

export interface InsightContext {
  overview: Overview;
  trends: TrendPoint[];
  pages: RankedItem[];
  referrers: RankedItem[];
  events: RankedItem[];
}

export interface IngestError {
  index: number;
  message: string;
}

export interface IngestResult {
  accepted: number;
  rejected: number;
  errors: IngestError[];
}

interface NormalisedEvent {
  projectKey: string;
  projectName: string;
  type: "pageview" | "event";
  name: string | null;
  path: string;
  url: string | null;
  referrer: string | null;
  referrerHost: string | null;
  source: string;
  medium: string | null;
  campaign: string | null;
  sessionId: string;
  visitorId: string;
  userAgent: string | null;
  payloadJson: string | null;
  createdAt: string;
}

export class InputError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "InputError";
    this.statusCode = statusCode;
  }
}

export function toSqliteTimestamp(value: string | Date = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new InputError("Invalid timestamp supplied.");
  }

  return date.toISOString().slice(0, 19).replace("T", " ");
}

function startOfUtcDay(date: Date = new Date()): Date {
  const copy = new Date(date);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
}

function addUtcDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_IN_DAY);
}

function parseReferrerHost(referrer: string | null): string | null {
  if (!referrer) {
    return null;
  }

  try {
    return new URL(referrer).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function extractPath(url: string | null, fallback: string | null): string {
  if (fallback) {
    return sanitisePath(fallback);
  }

  if (!url) {
    return "/";
  }

  try {
    const parsed = new URL(url);
    return sanitisePath(`${parsed.pathname}${parsed.search}` || "/");
  } catch {
    return "/";
  }
}

function normaliseText(value: unknown, fallback: string | null = null): string | null {
  if (typeof value !== "string") {
    return fallback;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function normaliseBoundedText(
  value: unknown,
  label: string,
  maxLength: number,
  fallback: string | null = null
): string | null {
  const text = normaliseText(value, fallback);
  if (!text) {
    return text;
  }

  if (text.length > maxLength) {
    throw new InputError(`${label} must be ${maxLength} characters or fewer.`);
  }

  return text;
}

function sanitisePath(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return "/";
  }

  try {
    const parsed = new URL(trimmed);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    const withoutHash = trimmed.split("#")[0] || "/";
    if (withoutHash.startsWith("/")) {
      return withoutHash;
    }

    return `/${withoutHash.replace(/^\/+/, "")}`;
  }
}

function normalisePayload(payload: unknown): string | null {
  if (payload === undefined) {
    return null;
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new InputError("payload must be a JSON object when provided.");
  }

  const json = JSON.stringify(payload);
  if (json.length > 8000) {
    throw new InputError("Payload is too large. Keep event payloads under 8KB.");
  }

  return json;
}

function deriveSource(utmSource: string | null, referrerHost: string | null): string {
  if (utmSource) {
    return utmSource;
  }

  if (referrerHost) {
    return referrerHost;
  }

  return "direct";
}

export function normaliseEvent(rawEvent: unknown, headers: HeaderMap = {}): NormalisedEvent {
  if (!rawEvent || typeof rawEvent !== "object" || Array.isArray(rawEvent)) {
    throw new InputError("Each event payload must be a JSON object.");
  }

  const event = rawEvent as RawEvent;
  const projectKey = normaliseBoundedText(event.projectKey, "projectKey", MAX_PROJECT_KEY_LENGTH);
  const type = normaliseText(event.type);
  const sessionId = normaliseBoundedText(event.sessionId, "sessionId", MAX_ID_LENGTH);
  const visitorId = normaliseBoundedText(event.visitorId, "visitorId", MAX_ID_LENGTH);

  if (!projectKey) {
    throw new InputError("projectKey is required.");
  }

  if (!PROJECT_KEY_PATTERN.test(projectKey)) {
    throw new InputError("projectKey may only contain letters, numbers, underscores, and hyphens.");
  }

  if (type !== "pageview" && type !== "event") {
    throw new InputError("type must be either 'pageview' or 'event'.");
  }

  if (!sessionId || !visitorId) {
    throw new InputError("sessionId and visitorId are required.");
  }

  const name =
    type === "event"
      ? normaliseBoundedText(event.name, "name", MAX_EVENT_NAME_LENGTH)
      : "page_view";

  if (type === "event" && !name) {
    throw new InputError("name is required for custom events.");
  }

  const url = normaliseBoundedText(event.url, "url", MAX_URL_LENGTH);
  const referrer = normaliseBoundedText(event.referrer, "referrer", MAX_URL_LENGTH);
  const referrerHost = parseReferrerHost(referrer);
  const utmSource = normaliseBoundedText(event.utmSource, "utmSource", MAX_SOURCE_LENGTH);
  const medium = normaliseBoundedText(event.utmMedium, "utmMedium", MAX_SOURCE_LENGTH);
  const campaign = normaliseBoundedText(event.utmCampaign, "utmCampaign", MAX_SOURCE_LENGTH);
  const path = extractPath(url, normaliseBoundedText(event.path, "path", MAX_PATH_LENGTH));

  if (path.length > MAX_PATH_LENGTH) {
    throw new InputError(`path must be ${MAX_PATH_LENGTH} characters or fewer.`);
  }

  return {
    projectKey,
    projectName: normaliseBoundedText(event.projectName, "projectName", MAX_PROJECT_NAME_LENGTH, projectKey) || projectKey,
    type,
    name,
    path,
    url,
    referrer,
    referrerHost,
    source: deriveSource(utmSource, referrerHost),
    medium,
    campaign,
    sessionId,
    visitorId,
    userAgent: normaliseBoundedText(event.userAgent || headers["user-agent"], "userAgent", MAX_USER_AGENT_LENGTH),
    payloadJson: normalisePayload(event.payload),
    createdAt: toSqliteTimestamp((event.timestamp as string | Date | undefined) || new Date())
  };
}

function readIncomingEvents(body: unknown): unknown[] {
  if (Array.isArray(body)) {
    return body;
  }

  if (body && typeof body === "object" && "events" in (body as RawEvent)) {
    const events = (body as { events?: unknown }).events;
    if (!Array.isArray(events)) {
      throw new InputError("events must be an array when provided.");
    }

    return events;
  }

  return [body];
}

export function ingestEvents(body: unknown, headers: HeaderMap = {}): IngestResult {
  const incoming = readIncomingEvents(body);
  if (!incoming.length) {
    throw new InputError("At least one event is required.");
  }

  if (incoming.length > MAX_BATCH_SIZE) {
    throw new InputError(`Batch requests are limited to ${MAX_BATCH_SIZE} events.`);
  }

  const events: NormalisedEvent[] = [];
  const errors: IngestError[] = [];

  incoming.forEach((entry, index) => {
    try {
      events.push(normaliseEvent(entry, headers));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid event payload.";
      errors.push({ index, message });
    }
  });

  const db = getDb();

  const upsertProject = db.prepare(`
    INSERT INTO projects (public_key, name, first_seen_at, last_seen_at)
    VALUES (@projectKey, @projectName, @createdAt, @createdAt)
    ON CONFLICT(public_key) DO UPDATE SET
      name = COALESCE(excluded.name, projects.name),
      last_seen_at = excluded.last_seen_at
  `);

  const insertEvent = db.prepare(`
    INSERT INTO events (
      project_key,
      session_id,
      visitor_id,
      event_type,
      event_name,
      path,
      url,
      referrer,
      referrer_host,
      source,
      medium,
      campaign,
      user_agent,
      payload_json,
      created_at
    ) VALUES (
      @projectKey,
      @sessionId,
      @visitorId,
      @type,
      @name,
      @path,
      @url,
      @referrer,
      @referrerHost,
      @source,
      @medium,
      @campaign,
      @userAgent,
      @payloadJson,
      @createdAt
    )
  `);

  const transaction = db.transaction((rows: NormalisedEvent[]) => {
    for (const row of rows) {
      upsertProject.run(row);
      insertEvent.run(row);
    }
  });

  if (events.length > 0) {
    transaction(events);
  }

  return {
    accepted: events.length,
    rejected: errors.length,
    errors
  };
}

function getProject(projectKey: string): ProjectSummary | undefined {
  const db = getDb();
  return db
    .prepare(`
      SELECT
        public_key AS key,
        name,
        first_seen_at AS firstSeenAt,
        last_seen_at AS lastSeenAt,
        (SELECT COUNT(*) FROM events WHERE project_key = projects.public_key) AS totalEvents
      FROM projects
      WHERE public_key = ?
    `)
    .get(projectKey) as ProjectSummary | undefined;
}

function ensureProject(projectKey: string): ProjectSummary {
  const project = getProject(projectKey);
  if (!project) {
    throw new InputError(`Unknown project '${projectKey}'.`, 404);
  }

  return project;
}

function getWindowBounds(windowDays = 7): {
  safeDays: number;
  todayStart: string;
  tomorrowStart: string;
  yesterdayStart: string;
  windowStart: string;
} {
  const numericDays = Number(windowDays);
  const safeDays = Number.isFinite(numericDays) ? Math.max(1, Math.min(90, numericDays)) : 7;
  const todayStart = startOfUtcDay(new Date());
  const tomorrowStart = addUtcDays(todayStart, 1);
  const yesterdayStart = addUtcDays(todayStart, -1);
  const windowStart = addUtcDays(todayStart, -(safeDays - 1));

  return {
    safeDays,
    todayStart: toSqliteTimestamp(todayStart),
    tomorrowStart: toSqliteTimestamp(tomorrowStart),
    yesterdayStart: toSqliteTimestamp(yesterdayStart),
    windowStart: toSqliteTimestamp(windowStart)
  };
}

function zeroMetrics(): Metrics {
  return {
    pageviews: 0,
    sessions: 0,
    visitors: 0,
    customEvents: 0
  };
}

function metricRowToObject(row: Partial<Metrics> | undefined): Metrics {
  return {
    pageviews: row?.pageviews || 0,
    sessions: row?.sessions || 0,
    visitors: row?.visitors || 0,
    customEvents: row?.customEvents || 0
  };
}

function getMetrics(projectKey: string, startAt: string, endAt: string): Metrics {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT
        SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS pageviews,
        COUNT(DISTINCT session_id) AS sessions,
        COUNT(DISTINCT visitor_id) AS visitors,
        SUM(CASE WHEN event_type = 'event' THEN 1 ELSE 0 END) AS customEvents
      FROM events
      WHERE project_key = ?
        AND created_at >= ?
        AND created_at < ?
    `)
    .get(projectKey, startAt, endAt) as Partial<Metrics> | undefined;

  return metricRowToObject(row);
}

function getChange(currentValue: number, previousValue: number): number | null {
  if (previousValue === 0) {
    return currentValue === 0 ? 0 : null;
  }

  return Number((((currentValue - previousValue) / previousValue) * 100).toFixed(1));
}

export function listProjects(): ProjectSummary[] {
  const db = getDb();
  return db
    .prepare(`
      SELECT
        public_key AS key,
        name,
        first_seen_at AS firstSeenAt,
        last_seen_at AS lastSeenAt,
        (SELECT COUNT(*) FROM events WHERE project_key = projects.public_key) AS totalEvents
      FROM projects
      ORDER BY last_seen_at DESC
    `)
    .all() as ProjectSummary[];
}

export function getOverview(projectKey: string, windowDays = 7): Overview {
  const project = ensureProject(projectKey);
  const bounds = getWindowBounds(windowDays);
  const totals = getMetrics(projectKey, bounds.windowStart, bounds.tomorrowStart);
  const today = getMetrics(projectKey, bounds.todayStart, bounds.tomorrowStart);
  const yesterday = getMetrics(projectKey, bounds.yesterdayStart, bounds.todayStart);
  const topPage = getTopPages(projectKey, bounds.safeDays, 1)[0]?.label || null;
  const topSource = getTopReferrers(projectKey, bounds.safeDays, 1)[0]?.label || null;

  return {
    project,
    windowDays: bounds.safeDays,
    totals,
    today,
    yesterday,
    change: {
      pageviews: getChange(today.pageviews, yesterday.pageviews),
      sessions: getChange(today.sessions, yesterday.sessions),
      visitors: getChange(today.visitors, yesterday.visitors),
      customEvents: getChange(today.customEvents, yesterday.customEvents)
    },
    topPage,
    topSource
  };
}

export function getTrends(projectKey: string, windowDays = 7): TrendPoint[] {
  ensureProject(projectKey);
  const bounds = getWindowBounds(windowDays);
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT
        substr(created_at, 1, 10) AS date,
        SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS pageviews,
        COUNT(DISTINCT session_id) AS sessions,
        COUNT(DISTINCT visitor_id) AS visitors,
        SUM(CASE WHEN event_type = 'event' THEN 1 ELSE 0 END) AS customEvents
      FROM events
      WHERE project_key = ?
        AND created_at >= ?
        AND created_at < ?
      GROUP BY substr(created_at, 1, 10)
      ORDER BY date ASC
    `)
    .all(projectKey, bounds.windowStart, bounds.tomorrowStart) as Array<{ date: string } & Partial<Metrics>>;

  const mapped = new Map(rows.map((row) => [row.date, metricRowToObject(row)]));
  const points: TrendPoint[] = [];
  const today = startOfUtcDay(new Date());

  for (let offset = bounds.safeDays - 1; offset >= 0; offset -= 1) {
    const date = addUtcDays(today, -offset).toISOString().slice(0, 10);
    const metrics = mapped.get(date) || zeroMetrics();
    points.push({ date, ...metrics });
  }

  return points;
}

export function getTopPages(projectKey: string, windowDays = 7, limit = 8): RankedItem[] {
  ensureProject(projectKey);
  const bounds = getWindowBounds(windowDays);
  const db = getDb();
  return db
    .prepare(`
      SELECT path AS label, COUNT(*) AS count
      FROM events
      WHERE project_key = ?
        AND event_type = 'pageview'
        AND created_at >= ?
        AND created_at < ?
      GROUP BY path
      ORDER BY count DESC, path ASC
      LIMIT ?
    `)
    .all(projectKey, bounds.windowStart, bounds.tomorrowStart, limit)
    .map((row) => ({
      label: (row as { label: string | null }).label || "/",
      count: Number((row as { count: number }).count || 0)
    }));
}

export function getTopReferrers(projectKey: string, windowDays = 7, limit = 8): RankedItem[] {
  ensureProject(projectKey);
  const bounds = getWindowBounds(windowDays);
  const db = getDb();
  return db
    .prepare(`
      SELECT COALESCE(source, 'direct') AS label, COUNT(*) AS count
      FROM events
      WHERE project_key = ?
        AND created_at >= ?
        AND created_at < ?
      GROUP BY COALESCE(source, 'direct')
      ORDER BY count DESC, label ASC
      LIMIT ?
    `)
    .all(projectKey, bounds.windowStart, bounds.tomorrowStart, limit)
    .map((row) => ({
      label: (row as { label: string | null }).label || "direct",
      count: Number((row as { count: number }).count || 0)
    }));
}

export function getTopEvents(projectKey: string, windowDays = 7, limit = 8): RankedItem[] {
  ensureProject(projectKey);
  const bounds = getWindowBounds(windowDays);
  const db = getDb();
  return db
    .prepare(`
      SELECT event_name AS label, COUNT(*) AS count
      FROM events
      WHERE project_key = ?
        AND event_type = 'event'
        AND created_at >= ?
        AND created_at < ?
      GROUP BY event_name
      ORDER BY count DESC, label ASC
      LIMIT ?
    `)
    .all(projectKey, bounds.windowStart, bounds.tomorrowStart, limit)
    .map((row) => ({
      label: (row as { label: string | null }).label || "unnamed_event",
      count: Number((row as { count: number }).count || 0)
    }));
}

export function buildInsightContext(projectKey: string, windowDays = 7): InsightContext {
  return {
    overview: getOverview(projectKey, windowDays),
    trends: getTrends(projectKey, windowDays),
    pages: getTopPages(projectKey, windowDays),
    referrers: getTopReferrers(projectKey, windowDays),
    events: getTopEvents(projectKey, windowDays)
  };
}
