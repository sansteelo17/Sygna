import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { config } from "./config.js";

let database: Database.Database | undefined;

export function getDb(): Database.Database {
  if (!database) {
    mkdirSync(dirname(config.dbPath), { recursive: true });
    database = new Database(config.dbPath);
    database.pragma("journal_mode = WAL");
    database.pragma("foreign_keys = ON");
    database.pragma("busy_timeout = 5000");
    initialise(database);
  }

  return database;
}

function initialise(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      public_key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_key TEXT NOT NULL,
      session_id TEXT NOT NULL,
      visitor_id TEXT NOT NULL,
      event_type TEXT NOT NULL CHECK (event_type IN ('pageview', 'event')),
      event_name TEXT,
      path TEXT,
      url TEXT,
      referrer TEXT,
      referrer_host TEXT,
      source TEXT,
      medium TEXT,
      campaign TEXT,
      user_agent TEXT,
      payload_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_key) REFERENCES projects(public_key) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_events_project_created_at ON events(project_key, created_at);
    CREATE INDEX IF NOT EXISTS idx_events_project_type ON events(project_key, event_type);
    CREATE INDEX IF NOT EXISTS idx_events_project_path ON events(project_key, path);
    CREATE INDEX IF NOT EXISTS idx_events_project_source ON events(project_key, source);
    CREATE INDEX IF NOT EXISTS idx_events_project_name ON events(project_key, event_name);
  `);
}
