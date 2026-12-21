INSERT INTO eligibility(id,term_id,day_id,person_id,group_id,officer)
SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
 d.term_id,d.id,m.person_id,m.group_id,m.officer
FROM days d
JOIN memberships m ON m.term_id=d.term_id AND m.group_id IN (SELECT value FROM json_each(d.groups))
WHERE d.state='draft'
ON CONFLICT(day_id,person_id) DO NOTHING;
UPDATE days SET state='open',version=version+1 WHERE state='draft';
