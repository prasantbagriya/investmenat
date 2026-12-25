CREATE TABLE IF NOT EXISTS account (
  id TEXT PRIMARY KEY,
  starting_balance REAL NOT NULL,
  cash_usd REAL NOT NULL,
  locked_margin_usd REAL NOT NULL,
  gross_realized_pnl_usd REAL NOT NULL DEFAULT 0,
  realized_pnl_usd REAL NOT NULL DEFAULT 0,
  total_fees_usd REAL NOT NULL DEFAULT 0,
  total_spread_usd REAL NOT NULL DEFAULT 0,
  total_slippage_usd REAL NOT NULL DEFAULT 0,
  peak_equity_usd REAL NOT NULL DEFAULT 100000,
  max_drawdown_pct REAL NOT NULL DEFAULT 0,
  daily_loss_date TEXT DEFAULT '',
  daily_loss_usd REAL NOT NULL DEFAULT 0,
  cursor_idx INTEGER NOT NULL DEFAULT 0,
  settings_json TEXT NOT NULL,
  last_scan_at TEXT DEFAULT '',
  last_cron_at TEXT DEFAULT '',
  cron_runs INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recommendations (
  rec_id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  display TEXT NOT NULL,
  grp TEXT NOT NULL,
  tag TEXT NOT NULL,
  tf TEXT NOT NULL,
  price REAL NOT NULL,
  status_label TEXT NOT NULL,
  action TEXT NOT NULL,
  side TEXT NOT NULL,
  score INTEGER NOT NULL,
  priority REAL NOT NULL,
  payload_json TEXT NOT NULL,
  scanned_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trades (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  status TEXT NOT NULL,
  side TEXT NOT NULL,
  opened_at TEXT DEFAULT '',
  closed_at TEXT DEFAULT '',
  updated_at TEXT NOT NULL,
  payload_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events_log (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  symbol TEXT DEFAULT '',
  message TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS screenshots (
  shot_id TEXT PRIMARY KEY,
  trade_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  display TEXT NOT NULL,
  phase TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  captured_ist TEXT NOT NULL,
  pnl_usd REAL,
  cost_usd REAL DEFAULT 0,
  score INTEGER,
  win_prob_pct REAL,
  svg TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS learned_edge (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  tf TEXT NOT NULL,
  side TEXT NOT NULL,
  outcome TEXT NOT NULL,
  features_json TEXT NOT NULL,
  pnl_r REAL,
  recorded_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cycle_lock (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trades_status_updated ON trades(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_trades_symbol_status ON trades(symbol, status);
CREATE INDEX IF NOT EXISTS idx_recs_priority ON recommendations(priority DESC);
CREATE INDEX IF NOT EXISTS idx_events_at ON events_log(at DESC);
CREATE INDEX IF NOT EXISTS idx_shots_captured ON screenshots(captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_learned_recorded ON learned_edge(recorded_at DESC);
