CREATE TABLE terms(
 id TEXT PRIMARY KEY NOT NULL,
 year TEXT NOT NULL COLLATE NOCASE,
 semester TEXT NOT NULL COLLATE NOCASE,
 active INTEGER NOT NULL CHECK(active IN (0,1)),
 state TEXT NOT NULL CHECK(state IN ('open','locked','archived')),
 version INTEGER NOT NULL CHECK(version>0),
 CHECK(state!='archived' OR active=0),
 UNIQUE(year,semester)
);
CREATE UNIQUE INDEX active_term ON terms(active) WHERE active=1;
