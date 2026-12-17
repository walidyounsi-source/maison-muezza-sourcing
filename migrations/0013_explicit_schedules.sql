ALTER TABLE outreach_queue ADD COLUMN dispatch_mode TEXT
  CHECK (dispatch_mode IN ('automatic','manual','scheduled'));

CREATE INDEX outreach_explicit_schedule ON outreach_queue(scheduled_at,id)
  WHERE dispatch_mode='scheduled' AND status='approved' AND held=0;

CREATE TRIGGER scheduled_mail_incident AFTER UPDATE OF status ON outreach_queue
WHEN NEW.dispatch_mode='scheduled' AND NEW.status IN ('uncertain','cancelled') AND NEW.status<>OLD.status
BEGIN
  INSERT INTO notifications(title,route) VALUES('Envoi programmé à vérifier','/messagerie?vue=incidents');
END;
