CREATE TABLE settings (
 id INTEGER PRIMARY KEY CHECK(id=1), department TEXT NOT NULL, zone TEXT NOT NULL,
 windows TEXT NOT NULL, rates TEXT NOT NULL, version INTEGER NOT NULL
);
CREATE TABLE days (
 id TEXT PRIMARY KEY NOT NULL, term_id TEXT NOT NULL REFERENCES terms(id),
 date TEXT NOT NULL, title TEXT NOT NULL, groups TEXT NOT NULL, sessions TEXT NOT NULL,
 uniform INTEGER NOT NULL CHECK(uniform IN(0,1)), mode TEXT NOT NULL CHECK(mode IN('check','flat')),
 rates TEXT NOT NULL, zone TEXT NOT NULL, windows TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN('draft','open','finalized','reopened')),
 version INTEGER NOT NULL DEFAULT 1, UNIQUE(term_id,id), UNIQUE(term_id,date,title)
);
CREATE TABLE checkpoints (
 id TEXT PRIMARY KEY NOT NULL, day_id TEXT NOT NULL REFERENCES days(id),
 kind TEXT NOT NULL CHECK(kind IN('AM_IN','AM_OUT','PM_IN','PM_OUT','UNIFORM')),
 UNIQUE(day_id,kind), UNIQUE(day_id,id)
);
CREATE TABLE eligibility (
 id TEXT PRIMARY KEY NOT NULL, term_id TEXT NOT NULL, day_id TEXT NOT NULL,
 person_id TEXT NOT NULL, group_id TEXT NOT NULL, officer INTEGER NOT NULL CHECK(officer IN(0,1)),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)),
 FOREIGN KEY(term_id,day_id) REFERENCES days(term_id,id),
 FOREIGN KEY(term_id,person_id) REFERENCES memberships(term_id,person_id),
 UNIQUE(day_id,person_id), UNIQUE(day_id,id)
);
CREATE INDEX eligibility_groups ON eligibility(day_id,group_id,active);
CREATE TABLE eligibility_previews (
 token TEXT PRIMARY KEY NOT NULL, actor TEXT NOT NULL REFERENCES accounts(id),
 day_id TEXT NOT NULL REFERENCES days(id), data TEXT, expires INTEGER NOT NULL,
 request_key TEXT NOT NULL, digest TEXT NOT NULL, group_id TEXT NOT NULL, maximum INTEGER NOT NULL,
 active INTEGER NOT NULL, UNIQUE(actor,day_id,request_key)
);
CREATE INDEX eligibility_expiry ON eligibility_previews(expires);
