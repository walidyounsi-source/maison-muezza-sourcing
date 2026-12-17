CREATE TABLE sessions (
  id TEXT PRIMARY KEY, actor TEXT NOT NULL REFERENCES users(role), expires_at TEXT NOT NULL
);
CREATE INDEX session_expiry ON sessions(expires_at);
