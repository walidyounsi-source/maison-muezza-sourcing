ALTER TABLE notifications ADD COLUMN kind TEXT NOT NULL DEFAULT 'activity';
UPDATE notifications SET kind=CASE
  WHEN title LIKE 'E-mail introuvable%' THEN 'contact'
  WHEN title LIKE 'À valider%' THEN 'draft'
  WHEN route='/messagerie?vue=inbox' THEN 'reply'
  WHEN route='/messagerie?vue=followups' THEN 'followup'
  WHEN route='/messagerie?vue=sent' THEN 'sent'
  WHEN route='/messagerie?vue=incidents' THEN 'scheduled_error'
  WHEN route='/parametres?section=gmail' THEN 'gmail_error'
  WHEN route='/sourcing' AND title LIKE 'Recherche · Erreur%' THEN 'automation'
  ELSE 'activity' END;

CREATE TABLE notification_preferences (
  role TEXT NOT NULL REFERENCES users(role),
  kind TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
  PRIMARY KEY (role,kind)
);
CREATE TABLE notification_reads (
  role TEXT NOT NULL REFERENCES users(role),
  notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  PRIMARY KEY (role,notification_id)
);
CREATE INDEX notification_reads_event ON notification_reads(notification_id);
CREATE INDEX notifications_kind ON notifications(kind,id);

ALTER TABLE push_devices ADD COLUMN role TEXT REFERENCES users(role);
ALTER TABLE push_devices ADD COLUMN last_status TEXT;
ALTER TABLE push_devices ADD COLUMN last_at TEXT;
ALTER TABLE push_devices ADD COLUMN retry_at TEXT;
ALTER TABLE push_devices ADD COLUMN failures INTEGER NOT NULL DEFAULT 0;

DROP TRIGGER reply_received;
CREATE TRIGGER reply_received AFTER INSERT ON email_messages
BEGIN
  INSERT INTO notifications(title,route,kind)
  SELECT CASE NEW.classification WHEN 'Catalogue reçu' THEN 'Catalogue fournisseur reçu'
    WHEN 'Devis reçu' THEN 'Devis fournisseur reçu' ELSE 'Réponse reçue' END || ' · ' || NEW.sender,
    '/messagerie?vue=inbox&supplier='||t.supplier_id,
    CASE NEW.classification WHEN 'Catalogue reçu' THEN 'catalogue' WHEN 'Devis reçu' THEN 'quote' ELSE 'reply' END
  FROM email_threads t WHERE t.gmail_id=NEW.gmail_thread;
END;

DROP TRIGGER draft_ready;
CREATE TRIGGER draft_ready AFTER INSERT ON outreach_queue
WHEN NEW.supplier_id IS NOT NULL AND NEW.status='draft' AND NEW.kind NOT IN ('follow7','follow21')
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES (
    CASE WHEN NEW.kind<>'reply' AND (SELECT mode FROM settings WHERE id=1)='automatic'
      THEN 'Brouillon automatique · ' ELSE 'À valider · ' END || NEW.recipient,
    '/messagerie?vue=review&supplier='||NEW.supplier_id,'draft');
END;

DROP TRIGGER followup_due;
CREATE TRIGGER followup_due AFTER INSERT ON outreach_queue
WHEN NEW.kind IN ('follow7','follow21') AND NEW.status='draft'
  AND (SELECT followup_notifications FROM settings WHERE id=1)=1
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES('Fournisseur à relancer','/messagerie?vue=followups&supplier='||NEW.supplier_id,'followup');
END;

DROP TRIGGER contact_missing;
CREATE TRIGGER contact_missing AFTER UPDATE OF details ON suppliers
WHEN NEW.email='' AND NEW.status IN ('À vérifier','Découvert','Qualifié','À contacter')
 AND json_extract(NEW.details,'$.contactSearch')='missing'
 AND coalesce(json_extract(OLD.details,'$.contactSearch'),'')<>'missing'
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES('E-mail introuvable · '||NEW.name,'/fournisseurs/'||NEW.id,'contact');
END;

DROP TRIGGER message_sent;
CREATE TRIGGER message_sent AFTER UPDATE OF status ON outreach_queue
WHEN NEW.status='sent' AND OLD.status<>'sent'
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES ('E-mail envoyé · '||NEW.recipient,
    CASE WHEN NEW.supplier_id IS NULL THEN '/messagerie?vue=internal' ELSE '/messagerie?vue=sent' END,
    CASE WHEN NEW.supplier_id IS NULL THEN 'activity' ELSE 'sent' END);
END;

DROP TRIGGER scheduled_mail_incident;
CREATE TRIGGER mail_incident AFTER UPDATE OF status ON outreach_queue
WHEN NEW.status<>OLD.status AND (NEW.status='uncertain' OR (NEW.dispatch_mode='scheduled' AND NEW.status='cancelled'))
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES(
    CASE WHEN NEW.dispatch_mode='scheduled' THEN 'Envoi programmé à vérifier' ELSE 'Envoi Gmail à vérifier' END,
    '/messagerie?vue=incidents'||coalesce('&supplier='||NEW.supplier_id,''),
    CASE WHEN NEW.dispatch_mode='scheduled' THEN 'scheduled_error' ELSE 'send_error' END);
END;

DROP TRIGGER gmail_fault_notice;
CREATE TRIGGER gmail_fault_notice AFTER UPDATE OF send_fault ON settings
WHEN NEW.send_fault IS NOT NULL AND NEW.send_fault IS NOT OLD.send_fault
 AND NOT EXISTS (SELECT 1 FROM notifications WHERE kind='gmail_error' AND created_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-6 hours'))
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES ('Envois suspendus · '||NEW.send_fault,'/parametres?section=gmail','gmail_error');
END;
CREATE TRIGGER gmail_sync_incident AFTER UPDATE OF state ON agent_runs
WHEN NEW.kind='Gmail' AND NEW.state='Erreur' AND OLD.state<>'Erreur'
 AND NOT EXISTS (SELECT 1 FROM notifications WHERE kind='gmail_error' AND created_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-6 hours'))
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES ('Synchronisation Gmail à vérifier','/parametres?section=gmail','gmail_error');
END;

DROP TRIGGER search_finished;
CREATE TRIGGER search_finished AFTER UPDATE OF state ON agent_runs
WHEN NEW.kind IN ('Manuel','Planifié') AND NEW.state<>OLD.state
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES
    ('Recherche · '||NEW.state||' · Résultats '||coalesce(NEW.found,0),'/sourcing',
      CASE WHEN NEW.state='Erreur' THEN 'automation' ELSE 'activity' END);
END;

CREATE TRIGGER supplier_interest AFTER UPDATE OF status ON suppliers
WHEN NEW.status='Opportunité intéressante' AND NEW.status<>OLD.status
 AND NOT EXISTS (SELECT 1 FROM notifications WHERE kind='supplier' AND route='/fournisseurs/'||NEW.id)
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES('Fournisseur intéressant · '||NEW.name,'/fournisseurs/'||NEW.id,'supplier');
END;
CREATE TRIGGER supplier_discovered_interest AFTER INSERT ON suppliers
WHEN EXISTS (SELECT 1 FROM supplier_opportunity_scores WHERE id=NEW.id AND opportunity_score>=65)
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES('Fournisseur intéressant · '||NEW.name,'/fournisseurs/'||NEW.id,'supplier');
END;

CREATE TRIGGER supplier_risk_added AFTER INSERT ON supplier_verifications WHEN NEW.state='critical'
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES('Risque fournisseur critique','/fournisseurs/'||NEW.supplier_id||'?section=verification','risk');
END;
CREATE TRIGGER supplier_risk_changed AFTER UPDATE OF state ON supplier_verifications
WHEN NEW.state='critical' AND OLD.state<>'critical'
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES('Risque fournisseur critique','/fournisseurs/'||NEW.supplier_id||'?section=verification','risk');
END;

CREATE TRIGGER supplier_high_risk_added AFTER INSERT ON suppliers
WHEN NEW.risk>=60
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES('Risque fournisseur élevé','/fournisseurs/'||NEW.id||'?section=verification','risk');
END;
CREATE TRIGGER supplier_high_risk_changed AFTER UPDATE OF risk ON suppliers
WHEN NEW.risk>=60 AND OLD.risk<60
BEGIN
  INSERT INTO notifications(title,route,kind) VALUES('Risque fournisseur élevé','/fournisseurs/'||NEW.id||'?section=verification','risk');
END;
