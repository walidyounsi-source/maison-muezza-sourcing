CREATE TABLE gmail_files (
 document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
 message_id TEXT NOT NULL REFERENCES email_messages(gmail_id) ON DELETE CASCADE,
 part_index INTEGER NOT NULL, size INTEGER NOT NULL,
 UNIQUE(message_id,part_index)
);
CREATE TABLE registry_terms (
 source_id TEXT NOT NULL REFERENCES search_strategies(id) ON DELETE CASCADE,
 term TEXT NOT NULL, page INTEGER NOT NULL, fresh INTEGER NOT NULL,
 checked_at TEXT NOT NULL, PRIMARY KEY(source_id,term)
);
ALTER TABLE search_results ADD COLUMN term TEXT;
CREATE INDEX results_by_term ON search_results(source_id,term);
