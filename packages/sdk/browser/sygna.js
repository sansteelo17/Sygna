(function attachSygna(global) {
  const sdk = {
    createClient: null,
    init: null
  };

  function createClient(options) {
    const moduleOptions = {
      autoPageviews: true,
      trackInitialPageview: true,
      sessionTtlMs: 30 * 60 * 1000,
      ...options,
      ingestKey: typeof options.ingestKey === "string" ? options.ingestKey.trim() : ""
    };

    const VISITOR_KEY = "__sygna_visitor_id";
    const SESSION_KEY = "__sygna_session_id";
    const LAST_SEEN_KEY = "__sygna_last_seen_at";
    let cleanup = null;
    let started = false;

    function makeId() {
      if (global.crypto && typeof global.crypto.randomUUID === "function") {
        return global.crypto.randomUUID();
      }
      return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }

    function read(storage, key) {
      try {
        return storage.getItem(key);
      } catch {
        return null;
      }
    }

    function write(storage, key, value) {
      try {
        storage.setItem(key, value);
      } catch {
        // Ignore storage failures.
      }
    }

    function identity() {
      const visitorId = read(global.localStorage, VISITOR_KEY) || makeId();
      const lastSeen = Number(read(global.sessionStorage, LAST_SEEN_KEY) || 0);
      const expired = !lastSeen || Date.now() - lastSeen > moduleOptions.sessionTtlMs;
      const sessionId = expired ? makeId() : read(global.sessionStorage, SESSION_KEY) || makeId();
      write(global.localStorage, VISITOR_KEY, visitorId);
      write(global.sessionStorage, SESSION_KEY, sessionId);
      write(global.sessionStorage, LAST_SEEN_KEY, String(Date.now()));
      return { visitorId, sessionId };
    }

    function normaliseOptionalString(value) {
      if (typeof value !== "string") {
        return undefined;
      }
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }

    function normaliseEventName(name) {
      const trimmed = normaliseOptionalString(name);
      if (!trimmed) {
        throw new Error("trackEvent(name, payload) requires a non-empty event name.");
      }
      return trimmed;
    }

    function normalisePayload(payload) {
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        throw new Error("trackEvent(name, payload) expects payload to be a plain object.");
      }
      return payload;
    }

    function normalisePageViewOverride(overrides) {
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

    function reportError(error) {
      if (typeof moduleOptions.onError === "function") {
        moduleOptions.onError(error);
      }
    }

    function ingestUrl() {
      const base = moduleOptions.apiUrl.replace(/\/+$/, "");
      return base.endsWith("/api") ? `${base}/ingest` : `${base}/api/ingest`;
    }

    function ingestHeaders() {
      const headers = { "Content-Type": "application/json" };
      if (moduleOptions.ingestKey) {
        headers["x-sygna-key"] = moduleOptions.ingestKey;
      }
      return headers;
    }

    function send(payload) {
      const ids = identity();
      const params = new URLSearchParams(global.location.search);
      const event = {
        projectKey: moduleOptions.projectKey,
        projectName: moduleOptions.projectName,
        sessionId: ids.sessionId,
        visitorId: ids.visitorId,
        url: global.location.href,
        path: `${global.location.pathname}${global.location.search}`,
        referrer: global.document.referrer || undefined,
        timestamp: new Date().toISOString(),
        utmSource: params.get("utm_source") || undefined,
        utmMedium: params.get("utm_medium") || undefined,
        utmCampaign: params.get("utm_campaign") || undefined,
        ...payload
      };

      const body = JSON.stringify(event);
      function sendBeaconFallback() {
        if (moduleOptions.ingestKey || typeof global.navigator.sendBeacon !== "function") {
          return false;
        }

        return global.navigator.sendBeacon(ingestUrl(), new Blob([body], { type: "application/json" }));
      }

      try {
        global.fetch(ingestUrl(), {
          method: "POST",
          headers: ingestHeaders(),
          body,
          keepalive: true,
          credentials: "omit"
        }).then((response) => {
          if (!response.ok) {
            throw new Error(`Sygna ingest failed with status ${response.status}.`);
          }
        }).catch((error) => {
          if (!sendBeaconFallback()) {
            reportError(error);
          }
        });
      } catch (error) {
        if (!sendBeaconFallback()) {
          reportError(error);
        }
      }
    }

    function instrumentNavigation(callback) {
      const originalPushState = global.history.pushState.bind(global.history);
      const originalReplaceState = global.history.replaceState.bind(global.history);
      global.history.pushState = function pushState() {
        originalPushState.apply(global.history, arguments);
        callback();
      };
      global.history.replaceState = function replaceState() {
        originalReplaceState.apply(global.history, arguments);
        callback();
      };
      global.addEventListener("popstate", callback);
      return function unpatch() {
        global.history.pushState = originalPushState;
        global.history.replaceState = originalReplaceState;
        global.removeEventListener("popstate", callback);
      };
    }

    return {
      init() {
        if (started) return;
        started = true;
        if (moduleOptions.trackInitialPageview) {
          this.trackPageView();
        }
        if (moduleOptions.autoPageviews) {
          cleanup = instrumentNavigation(() => this.trackPageView());
        }
      },
      destroy() {
        if (cleanup) cleanup();
        cleanup = null;
        started = false;
      },
      trackPageView(overrides) {
        try {
          send({ type: "pageview", name: "page_view", ...normalisePageViewOverride(overrides) });
        } catch (error) {
          reportError(error);
        }
      },
      trackEvent(name, payload) {
        try {
          send({ type: "event", name: normaliseEventName(name), payload: normalisePayload(payload || {}) });
        } catch (error) {
          reportError(error);
        }
      }
    };
  }

  sdk.createClient = createClient;
  sdk.init = function init(options) {
    const client = createClient(options);
    client.init();
    return client;
  };

  global.Sygna = sdk;
})(window);
