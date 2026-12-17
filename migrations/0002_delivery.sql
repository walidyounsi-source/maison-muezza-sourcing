ALTER TABLE settings ADD COLUMN report_mail INTEGER NOT NULL DEFAULT 0 CHECK(report_mail IN (0,1));
ALTER TABLE outreach_queue ADD COLUMN report_id TEXT;
CREATE UNIQUE INDEX once_per_report ON outreach_queue(report_id) WHERE report_id IS NOT NULL;
