CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, route TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TRIGGER search_started AFTER INSERT ON agent_runs WHEN NEW.kind IN ('Manuel','Planifié')
BEGIN
  INSERT INTO notifications(title,route) VALUES ('Recherche de fournisseurs lancée','/sourcing');
END;
CREATE TRIGGER search_finished AFTER UPDATE OF state ON agent_runs
WHEN NEW.kind IN ('Manuel','Planifié') AND NEW.state<>OLD.state
BEGIN
  INSERT INTO notifications(title,route) VALUES ('Recherche · ' || NEW.state || ' · Résultats ' || coalesce(NEW.found,0),'/sourcing');
END;
CREATE TRIGGER draft_ready AFTER INSERT ON outreach_queue
WHEN NEW.supplier_id IS NOT NULL AND NEW.status='draft'
BEGIN
  INSERT INTO notifications(title,route) VALUES (
    CASE WHEN NEW.kind<>'reply' AND (SELECT mode FROM settings WHERE id=1)='automatic'
      THEN 'Brouillon automatique · ' ELSE 'À valider · ' END || NEW.recipient,'/messagerie');
END;
CREATE TRIGGER message_sent AFTER UPDATE OF status ON outreach_queue
WHEN NEW.status='sent' AND OLD.status<>'sent'
BEGIN
  INSERT INTO notifications(title,route) VALUES ('E-mail envoyé · ' || NEW.recipient,'/messagerie?vue=sent');
END;
CREATE TRIGGER reply_received AFTER INSERT ON email_messages
BEGIN
  INSERT INTO notifications(title,route) VALUES ('Réponse reçue · ' || NEW.sender,'/messagerie?vue=inbox');
END;
UPDATE outreach_queue SET body=trim(replace(char(10)||body||char(10),char(10)||(SELECT signature FROM settings WHERE id=1)||char(10),char(10)||'Prénom - Co-founder de Maison Muezza'||char(10)),char(10))
WHERE status IN ('draft','approved') AND length((SELECT signature FROM settings WHERE id=1))>4;
UPDATE settings SET signature='Prénom - Co-founder de Maison Muezza';
