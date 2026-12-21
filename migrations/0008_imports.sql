CREATE TABLE import_previews (
 op TEXT PRIMARY KEY REFERENCES operations(op), day_id TEXT NOT NULL REFERENCES days(id),
 version INTEGER NOT NULL, expires INTEGER NOT NULL, count INTEGER NOT NULL
);
CREATE INDEX imports_by_day ON import_previews(day_id);
CREATE TABLE import_undos (
 batch TEXT PRIMARY KEY REFERENCES revisions(revision_id),
 revision TEXT NOT NULL UNIQUE REFERENCES revisions(revision_id),
 restored INTEGER NOT NULL, conflicts TEXT NOT NULL
);
