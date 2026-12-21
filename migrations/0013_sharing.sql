CREATE TABLE shares (
 id TEXT PRIMARY KEY NOT NULL, term_id TEXT NOT NULL REFERENCES terms(id),
 mode TEXT NOT NULL CHECK(mode IN ('lookup','sheet')), payments INTEGER NOT NULL CHECK(payments IN (0,1)),
 digest TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 version INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX active_shares ON shares(term_id,mode) WHERE active=1;
CREATE TABLE lookup_codes (
 term_id TEXT NOT NULL, person_id TEXT NOT NULL, digest TEXT NOT NULL, version INTEGER NOT NULL,
 PRIMARY KEY(term_id,person_id), FOREIGN KEY(term_id,person_id) REFERENCES memberships(term_id,person_id)
);
CREATE TABLE lookup_limits(bucket TEXT PRIMARY KEY NOT NULL,expires INTEGER NOT NULL,attempts INTEGER NOT NULL);
CREATE INDEX lookup_expiry ON lookup_limits(expires);
