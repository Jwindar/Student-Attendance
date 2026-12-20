CREATE TABLE revisions (
  revision_id TEXT PRIMARY KEY NOT NULL,
  scope TEXT NOT NULL,
  seq INTEGER NOT NULL,
  actor TEXT NOT NULL,
  request_key TEXT NOT NULL,
  digest TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(scope,seq),
  UNIQUE(actor,scope,request_key)
);
CREATE TABLE changes (
  revision_id TEXT NOT NULL REFERENCES revisions(revision_id),
  ordinal INTEGER NOT NULL,
  kind TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL,
  PRIMARY KEY(revision_id, ordinal)
);
CREATE INDEX changes_by_resource ON changes(kind,resource_id);

-- Successful checks never insert rows. Failed checks abort the entire D1 batch.
CREATE TABLE preconditions (ok INTEGER NOT NULL CONSTRAINT stale_state CHECK(ok=1));

CREATE TABLE operations (
  op TEXT PRIMARY KEY NOT NULL,
  actor TEXT NOT NULL,
  scope TEXT NOT NULL,
  manifest TEXT NOT NULL,
  published TEXT REFERENCES revisions(revision_id)
);
CREATE TABLE chunks (
  op TEXT NOT NULL REFERENCES operations(op),
  part INTEGER NOT NULL,
  digest TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY(op,part)
);
CREATE VIEW published_chunks AS
  SELECT o.scope,o.published,c.part,c.data FROM operations o
  JOIN chunks c ON c.op=o.op WHERE o.published IS NOT NULL;
