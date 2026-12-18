ALTER TABLE email_messages ADD COLUMN folder TEXT NOT NULL DEFAULT 'inbox'
  CHECK (folder IN ('inbox','archive','trash'));
ALTER TABLE email_messages ADD COLUMN starred INTEGER NOT NULL DEFAULT 0
  CHECK (starred IN (0,1));

CREATE INDEX email_messages_folder_date ON email_messages(folder,received_at DESC,gmail_id);
