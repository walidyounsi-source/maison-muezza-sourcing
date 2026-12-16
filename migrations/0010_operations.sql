ALTER TABLE settings ADD COLUMN source_minutes INTEGER NOT NULL DEFAULT 15 CHECK(source_minutes IN (15,30,60,120,360,720,1440));
ALTER TABLE settings ADD COLUMN gmail_minutes INTEGER NOT NULL DEFAULT 15 CHECK(gmail_minutes IN (15,30,60,120));
ALTER TABLE settings ADD COLUMN source_limit INTEGER NOT NULL DEFAULT 300 CHECK(source_limit BETWEEN 1 AND 1000);
ALTER TABLE settings ADD COLUMN gmail_limit INTEGER NOT NULL DEFAULT 1000 CHECK(gmail_limit BETWEEN 1 AND 1000);
ALTER TABLE settings ADD COLUMN simulation INTEGER NOT NULL DEFAULT 0 CHECK(simulation IN (0,1));
ALTER TABLE settings ADD COLUMN outreach_tier INTEGER NOT NULL DEFAULT 0 CHECK(outreach_tier BETWEEN 0 AND 4);
ALTER TABLE settings ADD COLUMN outreach_new INTEGER CHECK(outreach_new BETWEEN 1 AND 50);
ALTER TABLE settings ADD COLUMN outreach_mail INTEGER CHECK(outreach_mail BETWEEN 1 AND 100);
ALTER TABLE search_strategies ADD COLUMN consecutive_errors INTEGER NOT NULL DEFAULT 0;
CREATE TABLE source_backoff (host TEXT PRIMARY KEY, until_at TEXT NOT NULL);
CREATE INDEX outreach_dispatch_day ON outreach_queue(dispatch_day);
ALTER TABLE email_threads ADD COLUMN history_id TEXT;
CREATE TABLE source_robots (host TEXT PRIMARY KEY, body TEXT NOT NULL, expires_at TEXT NOT NULL);
ALTER TABLE search_strategies ADD COLUMN country TEXT NOT NULL DEFAULT '';
UPDATE search_strategies SET country=CASE id WHEN 'no-beauty' THEN 'NO' WHEN 'fi-beauty' THEN 'FI' ELSE 'FR' END
WHERE kind='registry';
