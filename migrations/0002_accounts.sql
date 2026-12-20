CREATE TABLE accounts (
  id TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','viewer','officer','treasurer')),
  groups TEXT NOT NULL, permissions TEXT NOT NULL, active INTEGER NOT NULL,
  version INTEGER NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL
);
CREATE TABLE sessions (
  digest TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id),
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_owner ON sessions(account);
CREATE INDEX sessions_expiry ON sessions(expires);
CREATE TABLE login_attempts (bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX attempts_expiry ON login_attempts(expires);
