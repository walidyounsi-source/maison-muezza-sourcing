CREATE TABLE push_identity(id INTEGER PRIMARY KEY CHECK(id=1), public_key TEXT NOT NULL, encrypted_key TEXT NOT NULL);
CREATE TABLE push_devices(id TEXT PRIMARY KEY, encrypted_subscription TEXT NOT NULL, cursor INTEGER NOT NULL, registered_at TEXT NOT NULL);
CREATE TRIGGER contact_missing AFTER UPDATE OF details ON suppliers
WHEN NEW.email='' AND NEW.status IN ('À vérifier','Découvert','Qualifié','À contacter')
 AND json_extract(NEW.details,'$.contactSearch')='missing'
 AND coalesce(json_extract(OLD.details,'$.contactSearch'),'')<>'missing'
BEGIN
 INSERT INTO notifications(title,route) VALUES('E-mail introuvable · '||NEW.name,'/fournisseurs/'||NEW.id);
END;
DROP TRIGGER message_sent;
CREATE TRIGGER message_sent AFTER UPDATE OF status ON outreach_queue
WHEN NEW.status='sent' AND OLD.status<>'sent'
BEGIN
 INSERT INTO notifications(title,route) VALUES ('E-mail envoyé · '||NEW.recipient,
   CASE WHEN NEW.supplier_id IS NULL THEN '/messagerie?vue=internal' ELSE '/messagerie?vue=sent' END);
END;
