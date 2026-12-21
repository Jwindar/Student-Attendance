CREATE TABLE restore_previews (
 token TEXT PRIMARY KEY NOT NULL, actor TEXT NOT NULL REFERENCES accounts(id),
 target TEXT NOT NULL REFERENCES revisions(revision_id), term TEXT NOT NULL REFERENCES terms(id),
 group_id TEXT NOT NULL, watermark INTEGER NOT NULL, expires INTEGER NOT NULL,
 payload TEXT, request_key TEXT NOT NULL, UNIQUE(actor,request_key)
);
CREATE INDEX revisions_resource ON revisions(resource_id);
CREATE INDEX revisions_editor ON revisions(actor,scope);
CREATE INDEX history_people ON changes((after_json->>'personId'),resource_id) WHERE kind='cell';
CREATE INDEX history_eligibility ON eligibility(term_id,person_id);
CREATE INDEX history_preview_expiry ON restore_previews(expires) WHERE payload IS NOT NULL;
