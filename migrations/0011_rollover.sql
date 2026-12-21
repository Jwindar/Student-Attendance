CREATE TABLE carry_links (
 obligation_id TEXT NOT NULL REFERENCES obligations(id),
 from_term_id TEXT NOT NULL REFERENCES terms(id),
 to_term_id TEXT NOT NULL REFERENCES terms(id),
 amount INTEGER NOT NULL CHECK(amount>0 AND amount=total-paid),
 paid INTEGER NOT NULL,
 total INTEGER NOT NULL,
 revision_id TEXT NOT NULL REFERENCES revisions(revision_id),
 CHECK(from_term_id<>to_term_id),
 PRIMARY KEY(obligation_id,to_term_id),
 UNIQUE(obligation_id,from_term_id)
);
CREATE INDEX carry_opening ON carry_links(to_term_id,obligation_id);
CREATE INDEX carry_closing ON carry_links(from_term_id,obligation_id);
CREATE TABLE rollover_previews (
 token TEXT PRIMARY KEY NOT NULL,
 actor TEXT NOT NULL REFERENCES accounts(id),
 term_id TEXT NOT NULL REFERENCES terms(id),
 request_key TEXT NOT NULL,
 digest TEXT NOT NULL,
 options TEXT NOT NULL,
 stamp TEXT NOT NULL,
 summary TEXT NOT NULL,
 expires INTEGER NOT NULL,
 UNIQUE(actor,request_key)
);
CREATE INDEX rollover_expiry ON rollover_previews(expires);

CREATE TABLE rollover_choices (
 token TEXT NOT NULL REFERENCES rollover_previews(token) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('debtors','fourthYears')),
 person_id TEXT NOT NULL,
 chosen INTEGER NOT NULL CHECK(chosen IN (0,1)),
 detail TEXT NOT NULL,
 PRIMARY KEY(token,kind,person_id)
);
