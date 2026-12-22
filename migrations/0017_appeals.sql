ALTER TABLE days ADD COLUMN finalized_at INTEGER;
UPDATE days SET finalized_at = COALESCE(
 (SELECT CAST((julianday(r.created_at)-2440587.5)*86400000 AS INTEGER)
  FROM revisions r JOIN changes c ON c.revision_id=r.revision_id
  WHERE r.scope='billing' AND c.kind='day' AND c.resource_id=days.id
    AND c.after_json->>'$.state'='finalized'
  ORDER BY r.rowid DESC LIMIT 1),
 CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)
) WHERE state='finalized';

CREATE TABLE appeals (
 id TEXT PRIMARY KEY NOT NULL,
 term_id TEXT NOT NULL,
 day_id TEXT NOT NULL,
 person_id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 note TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL,
 reviewed_by TEXT REFERENCES accounts(id),
 reviewed_at INTEGER,
 remarks TEXT NOT NULL DEFAULT '',
 approved_checkpoints TEXT NOT NULL DEFAULT '[]',
 version INTEGER NOT NULL DEFAULT 1,
 FOREIGN KEY(term_id,day_id) REFERENCES days(term_id,id),
 FOREIGN KEY(term_id,person_id) REFERENCES memberships(term_id,person_id)
);
CREATE UNIQUE INDEX appeals_one_pending ON appeals(day_id,person_id) WHERE status='pending';
CREATE INDEX appeals_term_status ON appeals(term_id,status,created_at DESC);
CREATE INDEX appeals_person ON appeals(term_id,person_id,created_at DESC);

CREATE TABLE appeal_images (
 id TEXT PRIMARY KEY NOT NULL,
 appeal_id TEXT NOT NULL REFERENCES appeals(id),
 ordinal INTEGER NOT NULL,
 mime TEXT NOT NULL CHECK(mime IN ('image/jpeg','image/webp','image/png')),
 size INTEGER NOT NULL CHECK(size>0 AND size<=204800),
 data TEXT NOT NULL,
 UNIQUE(appeal_id,ordinal)
);
