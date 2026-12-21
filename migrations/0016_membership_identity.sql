-- Freeze the identity used in each semester alongside its existing display name.
ALTER TABLE memberships ADD COLUMN number TEXT;
ALTER TABLE memberships ADD COLUMN surname TEXT;
ALTER TABLE memberships ADD COLUMN given TEXT;
ALTER TABLE memberships ADD COLUMN middle TEXT;

UPDATE memberships SET (number,surname,given,middle)=
 (SELECT number,surname,given,middle FROM people WHERE id=memberships.person_id);
CREATE UNIQUE INDEX membership_number ON memberships(term_id,number);

-- Initial enrollment and older backups supply only the person and display name.
CREATE TRIGGER membership_identity AFTER INSERT ON memberships WHEN NEW.number IS NULL
BEGIN
 UPDATE memberships SET (number,surname,given,middle)=
  (SELECT number,surname,given,middle FROM people WHERE id=NEW.person_id)
 WHERE term_id=NEW.term_id AND person_id=NEW.person_id;
END;

-- Graduates can have a balance without a membership in the destination.
CREATE TABLE carried_people (
 term_id TEXT NOT NULL REFERENCES terms(id),
 person_id TEXT NOT NULL REFERENCES people(id),
 number TEXT NOT NULL, name TEXT NOT NULL,
 PRIMARY KEY(term_id,person_id)
);
INSERT INTO carried_people
 SELECT DISTINCT l.to_term_id,p.id,p.number,p.name
 FROM carry_links l JOIN obligations o ON o.id=l.obligation_id JOIN people p ON p.id=o.person_id;

CREATE TRIGGER carried_identity AFTER INSERT ON carry_links
BEGIN
 INSERT OR IGNORE INTO carried_people
 SELECT NEW.to_term_id,p.id,coalesce(m.number,c.number,p.number),coalesce(m.name,c.name,p.name)
 FROM obligations o JOIN people p ON p.id=o.person_id
 LEFT JOIN memberships m ON m.person_id=p.id AND m.term_id=NEW.from_term_id
 LEFT JOIN carried_people c ON c.person_id=p.id AND c.term_id=NEW.from_term_id
 WHERE o.id=NEW.obligation_id;
END;
