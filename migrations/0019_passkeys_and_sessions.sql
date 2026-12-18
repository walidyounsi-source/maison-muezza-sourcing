CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL REFERENCES users(role),
  public_key TEXT NOT NULL,
  sign_count INTEGER NOT NULL CHECK(sign_count>=0),
  transports TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX passkeys_role ON passkeys(role,created_at);

ALTER TABLE sessions ADD COLUMN owner_role TEXT REFERENCES users(role);
ALTER TABLE sessions ADD COLUMN passkey_id TEXT REFERENCES passkeys(id) ON DELETE CASCADE;
ALTER TABLE sessions ADD COLUMN created_at TEXT;
ALTER TABLE sessions ADD COLUMN persistent INTEGER NOT NULL DEFAULT 0 CHECK(persistent IN (0,1));
CREATE INDEX sessions_owner ON sessions(owner_role,expires_at);
CREATE INDEX sessions_passkey ON sessions(passkey_id);

CREATE TABLE passkey_challenges (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK(purpose IN ('login','register')),
  challenge TEXT NOT NULL,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  role TEXT REFERENCES users(role),
  name TEXT,
  expires_at TEXT NOT NULL,
  CHECK ((purpose='login' AND session_id IS NULL AND role IS NULL) OR
    (purpose='register' AND session_id IS NOT NULL AND role IS NOT NULL))
);
CREATE INDEX passkey_challenges_expiry ON passkey_challenges(expires_at);
CREATE INDEX passkey_challenges_session ON passkey_challenges(session_id,purpose);
