CREATE TABLE receipts (
 id TEXT PRIMARY KEY NOT NULL,
 term_id TEXT NOT NULL REFERENCES terms(id),
 person_id TEXT NOT NULL REFERENCES people(id),
 actor_id TEXT NOT NULL REFERENCES accounts(id),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount>0),
 reference TEXT NOT NULL,
 collected_at TEXT NOT NULL,
 revision_id TEXT NOT NULL UNIQUE REFERENCES revisions(revision_id)
);
CREATE INDEX receipts_history ON receipts(term_id,person_id,collected_at,id);
CREATE TABLE allocations (
 receipt_id TEXT NOT NULL REFERENCES receipts(id),
 obligation_id TEXT NOT NULL REFERENCES obligations(id),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount>0),
 PRIMARY KEY(receipt_id,obligation_id)
);
CREATE INDEX allocations_by_debt ON allocations(obligation_id);
CREATE TABLE reversals (
 id TEXT PRIMARY KEY NOT NULL,
 receipt_id TEXT NOT NULL UNIQUE REFERENCES receipts(id),
 actor_id TEXT NOT NULL REFERENCES accounts(id),
 reason TEXT NOT NULL,
 revision_id TEXT NOT NULL UNIQUE REFERENCES revisions(revision_id)
);
CREATE VIEW balances AS
 SELECT b.*,b.total-b.paid outstanding FROM (
   SELECT p.*,coalesce((SELECT sum(a.amount) FROM allocations a
     WHERE a.obligation_id=p.id AND NOT EXISTS
       (SELECT 1 FROM reversals r WHERE r.receipt_id=a.receipt_id)),0) paid
   FROM posted p
 ) b;
