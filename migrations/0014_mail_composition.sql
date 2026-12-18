ALTER TABLE email_messages ADD COLUMN reply_headers TEXT;
ALTER TABLE email_threads ADD COLUMN compose_headers_checked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outreach_queue ADD COLUMN source_message TEXT REFERENCES email_messages(gmail_id);
ALTER TABLE outreach_queue ADD COLUMN compose_mode TEXT CHECK (compose_mode IN ('reply','reply-all','forward'));
ALTER TABLE outreach_queue ADD COLUMN recipients TEXT;
ALTER TABLE outreach_queue ADD COLUMN recipient_count INTEGER NOT NULL DEFAULT 1 CHECK (recipient_count BETWEEN 1 AND 5);

CREATE TABLE outgoing_files (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES outreach_queue(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 1048576),
  data TEXT NOT NULL
);
CREATE INDEX outgoing_files_message ON outgoing_files(message_id);
