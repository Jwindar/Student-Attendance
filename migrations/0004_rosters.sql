CREATE TABLE people (
 id TEXT PRIMARY KEY NOT NULL,
 number TEXT NOT NULL UNIQUE,
 surname TEXT NOT NULL, given TEXT NOT NULL, middle TEXT NOT NULL DEFAULT '',
 name TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE memberships (
 term_id TEXT NOT NULL REFERENCES terms(id), person_id TEXT NOT NULL REFERENCES people(id),
 year INTEGER NOT NULL CHECK(year IN (1,2,3,4)),
 officer INTEGER NOT NULL CHECK(officer IN (0,1)),
 group_id TEXT GENERATED ALWAYS AS (CASE WHEN officer THEN 'officers' ELSE CAST(year AS TEXT) END) STORED,
 name TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(term_id,person_id)
);
CREATE INDEX roster_groups ON memberships(term_id,group_id,name);
CREATE TABLE roster_previews (
 token TEXT PRIMARY KEY NOT NULL, actor TEXT NOT NULL REFERENCES accounts(id),
 term_id TEXT NOT NULL REFERENCES terms(id), group_id TEXT NOT NULL, year INTEGER NOT NULL,
 data TEXT NOT NULL, expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX roster_expiry ON roster_previews(expires);
