DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE check_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  source_updated_at TEXT,
  source_error TEXT,
  total INTEGER NOT NULL DEFAULT 0,
  ok_count INTEGER NOT NULL DEFAULT 0,
  warn_count INTEGER NOT NULL DEFAULT 0,
  down_count INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE check_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL,
  section TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  url TEXT NOT NULL,
  status TEXT NOT NULL,
  http_code INTEGER,
  final_url TEXT,
  redirected INTEGER NOT NULL DEFAULT 0,
  cross_domain INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER,
  error TEXT,
  note TEXT,
  tags TEXT,
  desc TEXT
);
--> statement-breakpoint
CREATE INDEX check_results_run_idx ON check_results (run_id);
