CREATE TABLE cells (
 day_id TEXT NOT NULL,
 eligibility_id TEXT NOT NULL,
 checkpoint_id TEXT NOT NULL,
 value TEXT NOT NULL CHECK(value IN ('checked','unchecked','excused')),
 reason TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL CHECK(version>0),
 revision_id TEXT NOT NULL REFERENCES revisions(revision_id),
 PRIMARY KEY(eligibility_id,checkpoint_id),
 FOREIGN KEY(day_id,eligibility_id) REFERENCES eligibility(day_id,id),
 FOREIGN KEY(day_id,checkpoint_id) REFERENCES checkpoints(day_id,id),
 CHECK((value='excused' AND length(trim(reason))>0) OR (value<>'excused' AND reason=''))
);
CREATE INDEX cells_revision ON cells(revision_id);
CREATE INDEX eligibility_members ON eligibility(term_id,person_id,active);
