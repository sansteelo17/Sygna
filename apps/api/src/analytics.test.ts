import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";

const tempDir = mkdtempSync(join(tmpdir(), "sygna-api-test-"));
process.env.SYGNA_DB_PATH = join(tempDir, "sygna.test.db");

const { getDb } = await import("./db.js");
const { ingestEvents, normaliseEvent } = await import("./analytics.js");

beforeEach(() => {
  const db = getDb();
  db.exec("DELETE FROM events; DELETE FROM projects;");
});

after(() => {
  try {
    getDb().close();
  } catch {
    // Ignore close errors during teardown.
  }

  rmSync(tempDir, { recursive: true, force: true });
});

test("normaliseEvent derives pageview defaults from the current URL", () => {
  const event = normaliseEvent(
    {
      projectKey: "yara",
      type: "pageview",
      url: "https://yara.example.com/players/bukayo-saka?tab=overview#bio",
      sessionId: "session-1",
      visitorId: "visitor-1"
    },
    { "user-agent": "Sygna Test Agent" }
  );

  assert.equal(event.projectName, "yara");
  assert.equal(event.name, "page_view");
  assert.equal(event.path, "/players/bukayo-saka?tab=overview");
  assert.equal(event.source, "direct");
  assert.equal(event.userAgent, "Sygna Test Agent");
});

test("ingestEvents accepts valid rows and reports invalid rows in the same batch", () => {
  const result = ingestEvents({
    events: [
      {
        projectKey: "salespot",
        projectName: "SaleSpot",
        type: "pageview",
        path: "/shops",
        sessionId: "session-1",
        visitorId: "visitor-1"
      },
      {
        projectKey: "salespot",
        projectName: "SaleSpot",
        type: "unknown",
        sessionId: "session-2",
        visitorId: "visitor-2"
      },
      {
        projectKey: "salespot",
        projectName: "SaleSpot",
        type: "event",
        name: "checkout_started",
        path: "/cart",
        sessionId: "session-3",
        visitorId: "visitor-3",
        payload: {
          step: 1
        }
      }
    ]
  });

  const db = getDb();
  const row = db.prepare("SELECT COUNT(*) AS eventCount FROM events").get() as { eventCount: number };
  const projects = db.prepare("SELECT COUNT(*) AS projectCount FROM projects").get() as { projectCount: number };

  assert.equal(result.accepted, 2);
  assert.equal(result.rejected, 1);
  assert.equal(result.errors[0]?.index, 1);
  assert.match(result.errors[0]?.message || "", /type must be either 'pageview' or 'event'/);
  assert.equal(row.eventCount, 2);
  assert.equal(projects.projectCount, 1);
});

test("ingestEvents rejects empty custom event names without writing rows", () => {
  const result = ingestEvents({
    projectKey: "yara",
    type: "event",
    name: "   ",
    sessionId: "session-1",
    visitorId: "visitor-1"
  });

  const db = getDb();
  const row = db.prepare("SELECT COUNT(*) AS eventCount FROM events").get() as { eventCount: number };

  assert.equal(result.accepted, 0);
  assert.equal(result.rejected, 1);
  assert.match(result.errors[0]?.message || "", /name is required for custom events/);
  assert.equal(row.eventCount, 0);
});
