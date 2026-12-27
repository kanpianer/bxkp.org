// Drizzle schema for this space: website monitoring runs and per-URL results.
//
// check_runs    — one row per monitoring run (manual, scheduled, or seed).
// check_results — one row per probed URL within a run, in source-file order.
// manual_reviews — one row per URL the user manually re-classified via the
//                  card's 复核 control; keyed by (section, name, kind, url)
//                  so the verdict survives later probe runs until changed.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const checkRuns = sqliteTable("check_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  // The `updatedAt` date string inside the source sites.json, e.g. "2026-11-14".
  sourceUpdatedAt: text("source_updated_at"),
  // Set when the source file itself could not be fetched/parsed for this run.
  sourceError: text("source_error"),
  total: integer("total").notNull().default(0),
  okCount: integer("ok_count").notNull().default(0),
  warnCount: integer("warn_count").notNull().default(0),
  downCount: integer("down_count").notNull().default(0),
});

export const checkResults = sqliteTable("check_results", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  runId: integer("run_id").notNull(),
  section: text("section").notNull(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["main", "backup"] }).notNull(),
  url: text("url").notNull(),
  status: text("status", { enum: ["ok", "warn", "down"] }).notNull(),
  httpCode: integer("http_code"),
  finalUrl: text("final_url"),
  redirected: integer("redirected", { mode: "boolean" })
    .notNull()
    .default(false),
  crossDomain: integer("cross_domain", { mode: "boolean" })
    .notNull()
    .default(false),
  latencyMs: integer("latency_ms"),
  error: text("error"),
  note: text("note"),
  // JSON-encoded string array from sites.json.
  tags: text("tags"),
  desc: text("desc"),
});

export const manualReviews = sqliteTable("manual_reviews", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  section: text("section").notNull(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["main", "backup"] }).notNull(),
  url: text("url").notNull(),
  // The user's confirmed verdict: ok （正常）, warn （异常）, down （失效）.
  status: text("status", { enum: ["ok", "warn", "down"] }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});
