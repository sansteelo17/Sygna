import Fastify, { type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import {
  InputError,
  buildInsightContext,
  getOverview,
  getTopEvents,
  getTopPages,
  getTopReferrers,
  getTrends,
  ingestEvents,
  listProjects
} from "./analytics.js";
import { config } from "./config.js";
import { getDb } from "./db.js";
import { buildRuleInsights } from "./insights.js";
import { maybePolishInsights } from "./llm.js";
import { enforceRateLimit } from "./rate-limit.js";

interface ProjectQuery {
  projectKey?: string;
  days?: string | number;
}

const app = Fastify({
  logger: true,
  bodyLimit: 1024 * 1024
});

await app.register(cors, {
  origin(origin, callback) {
    if (!origin) {
      callback(null, true);
      return;
    }

    const cleanedOrigin = origin.replace(/\/+$/, "");
    callback(null, config.allowedOrigins.includes(cleanedOrigin));
  },
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "x-sygna-key"]
});

function readWindowDays(request: FastifyRequest): number {
  const query = request.query as ProjectQuery;
  return query.days ? Number(query.days) : 14;
}

function readProjectKey(request: FastifyRequest): string {
  const query = request.query as ProjectQuery;
  if (typeof query.projectKey !== "string" || query.projectKey.trim().length === 0) {
    throw new InputError("projectKey query parameter is required.");
  }

  return query.projectKey.trim();
}

function readHeaderValue(value: unknown): string {
  if (typeof value === "string") {
    return value.trim();
  }

  if (Array.isArray(value)) {
    return typeof value[0] === "string" ? value[0].trim() : "";
  }

  return "";
}

function readHost(headers: Record<string, unknown>): string {
  const rawHost = readHeaderValue(headers.host).toLowerCase();
  if (!rawHost) {
    return "";
  }

  try {
    const parsed = new URL(rawHost.includes("://") ? rawHost : `http://${rawHost}`);
    return parsed.hostname.toLowerCase();
  } catch {
    return rawHost
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "")
      .replace(/:\d+$/, "")
      .replace(/^\[(.*)\]$/, "$1");
  }
}

function isLoopbackHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function assertHostAllowed(headers: Record<string, unknown>, allowedHosts: string[], label: string): void {
  if (!allowedHosts.length) {
    return;
  }

  const host = readHost(headers);
  if (!host || isLoopbackHost(host)) {
    return;
  }

  if (!allowedHosts.includes(host)) {
    throw new InputError(`${label} is not served on this hostname.`, 404);
  }
}

function readClientIp(request: FastifyRequest): string {
  const headers = request.headers as Record<string, unknown>;
  const forwarded = readHeaderValue(headers["cf-connecting-ip"])
    || readHeaderValue(headers["x-real-ip"])
    || readHeaderValue(headers["x-forwarded-for"]).split(",")[0]?.trim()
    || request.ip;

  return forwarded || "unknown";
}

function assertIngestAuthorized(headers: Record<string, unknown>): void {
  if (!config.ingestSecret) {
    return;
  }

  const suppliedKey = readHeaderValue(headers["x-sygna-key"]);
  if (suppliedKey !== config.ingestSecret) {
    throw new InputError("Invalid ingest key.", 401);
  }
}

app.get("/api/health", async () => {
  getDb();

  return {
    status: "ok"
  };
});

app.post("/api/ingest", async (request, reply) => {
  const headers = request.headers as Record<string, unknown>;
  assertHostAllowed(headers, config.ingestHosts, "Analytics ingest");
  enforceRateLimit(readClientIp(request), config.ingestRateLimitMax, config.ingestRateLimitWindowMs);
  assertIngestAuthorized(headers);
  const result = ingestEvents(request.body, headers);
  reply.code(result.accepted > 0 ? 202 : 422);
  return {
    ok: result.accepted > 0,
    ingested: result.accepted,
    accepted: result.accepted,
    rejected: result.rejected,
    errors: result.errors
  };
});

app.get("/api/projects", async (request) => {
  assertHostAllowed(request.headers as Record<string, unknown>, config.readHosts, "Analytics read API");
  return {
    projects: listProjects()
  };
});

app.get("/api/overview", async (request) => {
  assertHostAllowed(request.headers as Record<string, unknown>, config.readHosts, "Analytics read API");
  return getOverview(readProjectKey(request), readWindowDays(request));
});
app.get("/api/trends", async (request) => {
  assertHostAllowed(request.headers as Record<string, unknown>, config.readHosts, "Analytics read API");
  return { points: getTrends(readProjectKey(request), readWindowDays(request)) };
});
app.get("/api/pages", async (request) => {
  assertHostAllowed(request.headers as Record<string, unknown>, config.readHosts, "Analytics read API");
  return { items: getTopPages(readProjectKey(request), readWindowDays(request)) };
});
app.get("/api/referrers", async (request) => {
  assertHostAllowed(request.headers as Record<string, unknown>, config.readHosts, "Analytics read API");
  return { items: getTopReferrers(readProjectKey(request), readWindowDays(request)) };
});
app.get("/api/events", async (request) => {
  assertHostAllowed(request.headers as Record<string, unknown>, config.readHosts, "Analytics read API");
  return { items: getTopEvents(readProjectKey(request), readWindowDays(request)) };
});

app.get("/api/insights/daily", async (request) => {
  assertHostAllowed(request.headers as Record<string, unknown>, config.readHosts, "Analytics read API");
  const context = buildInsightContext(readProjectKey(request), readWindowDays(request));
  const base = buildRuleInsights(context);
  const polished = await maybePolishInsights({
    project: context.overview.project,
    overview: context.overview,
    pages: context.pages,
    referrers: context.referrers,
    events: context.events,
    trends: context.trends,
    summary: base.summary,
    whatChanged: base.whatChanged,
    anomaly: base.anomaly
  });

  if (!polished) {
    return base;
  }

  return {
    ...base,
    ...polished,
    mode: "llm",
    generatedAt: new Date().toISOString()
  };
});

app.setErrorHandler((error, request, reply) => {
  request.log.error(error);
  const err = error as { statusCode?: number; message?: string };
  const statusCode = typeof err.statusCode === "number" ? err.statusCode : 500;
  reply.status(statusCode).send({
    error: err.message || "Unexpected server error."
  });
});

app.listen({ host: config.host, port: config.port }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
