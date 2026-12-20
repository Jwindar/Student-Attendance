CREATE TABLE obligations (
 id TEXT PRIMARY KEY NOT NULL,
 term_id TEXT NOT NULL,
 day_id TEXT NOT NULL,
 person_id TEXT NOT NULL,
 component TEXT NOT NULL CHECK(component IN ('AM_IN','AM_OUT','PM_IN','PM_OUT','UNIFORM','FLAT')),
 group_id TEXT NOT NULL,
 collection_term_id TEXT NOT NULL REFERENCES terms(id),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount>0),
 version INTEGER NOT NULL DEFAULT 1,
 revision_id TEXT NOT NULL REFERENCES revisions(revision_id),
 FOREIGN KEY(term_id,day_id) REFERENCES days(term_id,id),
 FOREIGN KEY(day_id,person_id) REFERENCES eligibility(day_id,person_id),
 UNIQUE(day_id,person_id,component)
);
CREATE INDEX obligations_origin ON obligations(term_id,person_id);
CREATE INDEX obligations_owner ON obligations(collection_term_id,person_id);
CREATE TABLE adjustments (
 id TEXT PRIMARY KEY NOT NULL,
 obligation_id TEXT NOT NULL REFERENCES obligations(id),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount<>0),
 revision_id TEXT NOT NULL REFERENCES revisions(revision_id),
 UNIQUE(obligation_id,revision_id)
);
CREATE VIEW posted AS
 SELECT o.*,o.amount+COALESCE((SELECT sum(a.amount) FROM adjustments a WHERE a.obligation_id=o.id),0) total
 FROM obligations o;
CREATE TABLE billing_previews (
 token TEXT PRIMARY KEY NOT NULL,
 actor TEXT NOT NULL REFERENCES accounts(id),
 day_id TEXT NOT NULL REFERENCES days(id),
 request_key TEXT NOT NULL, digest TEXT NOT NULL,
 version INTEGER NOT NULL, checks INTEGER NOT NULL, summary TEXT NOT NULL,
 expires INTEGER NOT NULL, UNIQUE(actor,request_key)
);
CREATE INDEX billing_expiry ON billing_previews(expires);
CREATE INDEX billing_checks ON cells(day_id,version);

-- Include zero targets for inactive people and replaced pricing components
-- so a correction can cancel their previous posting.
CREATE VIEW assessment_targets AS
 SELECT d.id day_id,e.person_id,e.group_id,k.kind component,
 CASE WHEN e.active AND coalesce(c.value,'unchecked')='unchecked' THEN 1 ELSE 0 END missing,
 CASE WHEN e.active AND coalesce(c.value,'unchecked')='unchecked'
           AND (d.mode='check' OR k.kind='UNIFORM')
      THEN json_extract(d.rates,(CASE WHEN e.officer THEN '$.officer.' ELSE '$.student.' END)||k.kind)
      ELSE 0 END amount
 FROM days d JOIN eligibility e ON e.day_id=d.id JOIN checkpoints k ON k.day_id=d.id
 LEFT JOIN cells c ON c.eligibility_id=e.id AND c.checkpoint_id=k.id
 UNION ALL
 SELECT d.id,e.person_id,e.group_id,'FLAT',0,
 CASE WHEN e.active AND d.mode='flat' AND EXISTS (
   SELECT 1 FROM checkpoints k LEFT JOIN cells c ON c.eligibility_id=e.id AND c.checkpoint_id=k.id
   WHERE k.day_id=d.id AND k.kind<>'UNIFORM' AND coalesce(c.value,'unchecked')='unchecked')
 THEN json_extract(d.rates,CASE WHEN e.officer THEN '$.officer.FLAT' ELSE '$.student.FLAT' END)
 ELSE 0 END
 FROM days d JOIN eligibility e ON e.day_id=d.id;
CREATE VIEW assessment_deltas AS
 SELECT t.*,p.id obligation_id,t.amount-coalesce(p.total,0) delta
 FROM assessment_targets t LEFT JOIN posted p
 ON p.day_id=t.day_id AND p.person_id=t.person_id AND p.component=t.component;
