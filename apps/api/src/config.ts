import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(currentDir, "../../../");

function cleanUrl(value?: string): string {
  return typeof value === "string" ? value.replace(/\/+$/, "") : "";
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return Math.floor(parsed);
}

function parseOriginList(...values: Array<string | undefined>): string[] {
  const origins = new Set<string>();

  values
    .flatMap((value) => (typeof value === "string" ? value.split(",") : []))
    .map((value) => cleanUrl(value.trim()))
    .filter(Boolean)
    .forEach((value) => origins.add(value));

  return [...origins];
}

function cleanHost(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) {
    return "";
  }

  try {
    const parsed = new URL(trimmed.includes("://") ? trimmed : `http://${trimmed}`);
    return parsed.hostname.toLowerCase();
  } catch {
    return trimmed
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "")
      .replace(/:\d+$/, "")
      .replace(/^\[(.*)\]$/, "$1");
  }
}

function parseHostList(value?: string): string[] {
  if (typeof value !== "string") {
    return [];
  }

  const hosts = new Set<string>();
  for (const entry of value.split(",")) {
    const host = cleanHost(entry);
    if (host) {
      hosts.add(host);
    }
  }

  return [...hosts];
}

const dashboardOrigin = cleanUrl(process.env.SYGNA_DASHBOARD_ORIGIN || "http://localhost:5173");

export const config = {
  repoRoot,
  host: process.env.HOST || "0.0.0.0",
  port: Number(process.env.PORT || 4000),
  dbPath: process.env.SYGNA_DB_PATH || resolve(repoRoot, "data", "sygna.db"),
  dashboardOrigin,
  allowedOrigins: parseOriginList(
    process.env.SYGNA_ALLOWED_ORIGINS,
    dashboardOrigin,
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:4173",
    "http://127.0.0.1:4173"
  ),
  readHosts: parseHostList(process.env.SYGNA_READ_HOSTS),
  ingestHosts: parseHostList(process.env.SYGNA_INGEST_HOSTS),
  ingestRateLimitWindowMs: parsePositiveInteger(process.env.SYGNA_INGEST_RATE_LIMIT_WINDOW_MS, 60_000),
  ingestRateLimitMax: parsePositiveInteger(process.env.SYGNA_INGEST_RATE_LIMIT_MAX, 240),
  ingestSecret: process.env.SYGNA_INGEST_SECRET || "",
  enableAi: process.env.SYGNA_ENABLE_AI === "true",
  openAiKey: process.env.OPENAI_API_KEY || "",
  openAiModel: process.env.OPENAI_MODEL || "",
  openAiBaseUrl: cleanUrl(process.env.OPENAI_BASE_URL || "https://api.openai.com/v1")
};
