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
  tf TEXT DEFAULT '',
  side TEXT DEFAULT '',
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
  trade_id TEXT,
  symbol TEXT,
  tf TEXT,
  grp TEXT,
  outcome TEXT,
  won INTEGER,
  pnl_usd REAL,
  features_json TEXT,
  recorded_at TEXT
);
CREATE TABLE IF NOT EXISTS cycle_lock (
  name TEXT PRIMARY KEY,
  owner TEXT,
  expires_at INTEGER
);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  symbol TEXT NOT NULL,
  display TEXT DEFAULT '',
  key_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  repeat_mode TEXT NOT NULL DEFAULT 'once',
  cooldown_sec INTEGER NOT NULL DEFAULT 60,
  expires_at INTEGER,
  message TEXT DEFAULT '',
  params_json TEXT NOT NULL,
  channels_json TEXT NOT NULL,
  webhook TEXT,
  telegram_chat TEXT,
  last_value REAL,
  last_trigger_ts INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS alert_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  alert_id INTEGER,
  symbol TEXT DEFAULT '',
  message TEXT NOT NULL,
  price REAL,
  delivered_json TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS broker_tokens (
  broker TEXT PRIMARY KEY,
  enc_token TEXT NOT NULL,
  iv TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS user_broker_tokens (
  uid TEXT NOT NULL,
  broker TEXT NOT NULL,
  enc_token TEXT NOT NULL,
  iv TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (uid, broker)
);
CREATE INDEX IF NOT EXISTS idx_trades_status_updated ON trades(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_trades_symbol_status ON trades(symbol, status);
CREATE INDEX IF NOT EXISTS idx_recs_priority ON recommendations(priority DESC);
CREATE INDEX IF NOT EXISTS idx_events_at ON events_log(at DESC);
CREATE INDEX IF NOT EXISTS idx_shots_captured ON screenshots(captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_learned_recorded ON learned_edge(recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status);
CREATE INDEX IF NOT EXISTS idx_alert_events_ts ON alert_events(ts DESC);
