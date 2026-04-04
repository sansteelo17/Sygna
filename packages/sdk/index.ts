export interface SygnaClientOptions {
  projectKey: string;
  projectName?: string;
  apiUrl: string;
  ingestKey?: string;
  autoPageviews?: boolean;
  trackInitialPageview?: boolean;
  sessionTtlMs?: number;
  onError?: (error: unknown) => void;
}

export interface PageViewOverride {
  path?: string;
  url?: string;
  referrer?: string;
}

const VISITOR_KEY = "__sygna_visitor_id";
const SESSION_KEY = "__sygna_session_id";
const LAST_SEEN_KEY = "__sygna_last_seen_at";
const DEFAULT_TTL = 30 * 60 * 1000;

function inBrowser(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function readStorage(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(storage: Storage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore storage failures and keep tracking best-effort.
  }
}

function getIdentity(sessionTtlMs: number): { visitorId: string; sessionId: string } {
  const visitorId = readStorage(window.localStorage, VISITOR_KEY) || makeId();
  const lastSeen = Number(readStorage(window.sessionStorage, LAST_SEEN_KEY) || 0);
  const expired = !lastSeen || Date.now() - lastSeen > sessionTtlMs;
  const sessionId = expired ? makeId() : readStorage(window.sessionStorage, SESSION_KEY) || makeId();

  writeStorage(window.localStorage, VISITOR_KEY, visitorId);
  writeStorage(window.sessionStorage, SESSION_KEY, sessionId);
  writeStorage(window.sessionStorage, LAST_SEEN_KEY, String(Date.now()));

  return { visitorId, sessionId };
}

function getUtm(): { utmSource?: string; utmMedium?: string; utmCampaign?: string } {
  const params = new URLSearchParams(window.location.search);
  return {
    utmSource: params.get("utm_source") || undefined,
    utmMedium: params.get("utm_medium") || undefined,
    utmCampaign: params.get("utm_campaign") || undefined
  };
}

function resolveIngestUrl(apiUrl: string): string {
  const base = apiUrl.replace(/\/+$/, "");
  return base.endsWith("/api") ? `${base}/ingest` : `${base}/api/ingest`;
}

function buildIngestHeaders(ingestKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };

  if (ingestKey) {
    headers["x-sygna-key"] = ingestKey;
  }

  return headers;
}

function instrumentNavigation(callback: () => void): () => void {
  const originalPushState = window.history.pushState.bind(window.history);
  const originalReplaceState = window.history.replaceState.bind(window.history);

  window.history.pushState = function pushState(...args) {
    originalPushState(...args);
    callback();
  };

  window.history.replaceState = function replaceState(...args) {
    originalReplaceState(...args);
    callback();
  };

  const onPopState = () => callback();
  window.addEventListener("popstate", onPopState);

  return () => {
    window.history.pushState = originalPushState;
    window.history.replaceState = originalReplaceState;
    window.removeEventListener("popstate", onPopState);
  };
}

function normaliseOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normaliseEventName(name: string): string {
  const trimmed = normaliseOptionalString(name);
  if (!trimmed) {
    throw new Error("trackEvent(name, payload) requires a non-empty event name.");
  }

  return trimmed;
}

function normalisePayload(payload: Record<string, unknown>): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("trackEvent(name, payload) expects payload to be a plain object.");
  }

  return payload;
}

function normalisePageViewOverride(overrides: PageViewOverride | null | undefined): PageViewOverride {
  if (!overrides) {
    return {};
  }

  if (typeof overrides !== "object" || Array.isArray(overrides)) {
    throw new Error("trackPageView(overrides) expects overrides to be an object.");
  }

  return {
    path: normaliseOptionalString(overrides.path),
    url: normaliseOptionalString(overrides.url),
    referrer: normaliseOptionalString(overrides.referrer)
  };
}

export function createSygnaClient(options: SygnaClientOptions) {
  const config = {
    autoPageviews: true,
    trackInitialPageview: true,
    sessionTtlMs: DEFAULT_TTL,
    ...options,
    ingestKey: normaliseOptionalString(options.ingestKey)
  };

  const ingestUrl = resolveIngestUrl(config.apiUrl);
  let cleanup: (() => void) | null = null;
  let started = false;

  function reportError(error: unknown): void {
    if (typeof config.onError === "function") {
      config.onError(error);
    }
  }

  async function send(payload: Record<string, unknown>): Promise<void> {
    if (!inBrowser()) {
      return;
    }

    const identity = getIdentity(config.sessionTtlMs);
    const event = {
      projectKey: config.projectKey,
      projectName: config.projectName,
      sessionId: identity.sessionId,
      visitorId: identity.visitorId,
      url: window.location.href,
      path: `${window.location.pathname}${window.location.search}`,
      referrer: document.referrer || undefined,
      timestamp: new Date().toISOString(),
      ...getUtm(),
      ...payload
    };

    const body = JSON.stringify(event);

    const sendBeaconFallback = (): boolean => {
      if (config.ingestKey || typeof navigator.sendBeacon !== "function") {
        return false;
      }

      const blob = new Blob([body], { type: "application/json" });
      return navigator.sendBeacon(ingestUrl, blob);
    };

    try {
      const response = await fetch(ingestUrl, {
        method: "POST",
        headers: buildIngestHeaders(config.ingestKey),
        body,
        keepalive: true,
        credentials: "omit"
      });

      if (!response.ok) {
        throw new Error(`Sygna ingest failed with status ${response.status}.`);
      }
    } catch (error) {
      if (sendBeaconFallback()) {
        return;
      }

      reportError(error);
    }
  }

  return {
    init(): void {
      if (!inBrowser() || started) {
        return;
      }

      started = true;
      if (config.trackInitialPageview) {
        void this.trackPageView();
      }

      if (config.autoPageviews) {
        cleanup = instrumentNavigation(() => {
          void this.trackPageView();
        });
      }
    },
    destroy(): void {
      if (cleanup) {
        cleanup();
        cleanup = null;
      }

      started = false;
    },
    trackPageView(overrides: PageViewOverride = {}): Promise<void> {
      try {
        return send({
          type: "pageview",
          name: "page_view",
          ...normalisePageViewOverride(overrides)
        });
      } catch (error) {
        reportError(error);
        return Promise.resolve();
      }
    },
    trackEvent(name: string, payload: Record<string, unknown> = {}): Promise<void> {
      try {
        return send({
          type: "event",
          name: normaliseEventName(name),
          payload: normalisePayload(payload)
        });
      } catch (error) {
        reportError(error);
        return Promise.resolve();
      }
    }
  };
}

export function initSygna(options: SygnaClientOptions) {
  const client = createSygnaClient(options);
  client.init();
  return client;
}
