ALTER TABLE settings ADD COLUMN followup_first_days INTEGER NOT NULL DEFAULT 3 CHECK (followup_first_days BETWEEN 1 AND 30);
ALTER TABLE settings ADD COLUMN followup_second_days INTEGER NOT NULL DEFAULT 7 CHECK (followup_second_days BETWEEN 1 AND 30);
ALTER TABLE settings ADD COLUMN followup_auto INTEGER NOT NULL DEFAULT 0 CHECK (followup_auto IN (0,1));
ALTER TABLE settings ADD COLUMN followup_notifications INTEGER NOT NULL DEFAULT 1 CHECK (followup_notifications IN (0,1));

-- Recover the sequence on existing threads without changing message contents.
UPDATE email_threads
SET replied_at=(SELECT min(received_at) FROM email_messages m WHERE m.gmail_thread=email_threads.gmail_id
  AND m.classification NOT IN ('Absence temporaire','Réponse automatique'))
WHERE EXISTS (SELECT 1 FROM email_messages m WHERE m.gmail_thread=email_threads.gmail_id);

UPDATE outreach_queue AS reminder SET held=1,status='draft',dispatch_mode=NULL,approval_at=NULL,error=NULL
WHERE reminder.kind IN ('follow7','follow21') AND reminder.status='cancelled' AND reminder.error='Réponse reçue'
  AND EXISTS (SELECT 1 FROM outreach_queue initial JOIN email_threads t ON t.gmail_id=initial.gmail_thread
    WHERE initial.id=reminder.parent_id AND t.replied_at IS NULL);

UPDATE outreach_queue AS reminder SET kind='follow7',held=1,status='draft',approval_at=NULL,dispatch_mode=NULL
WHERE reminder.kind='follow21' AND reminder.status IN ('draft','approved') AND NOT EXISTS
  (SELECT 1 FROM outreach_queue first WHERE first.supplier_id=reminder.supplier_id AND first.kind='follow7');

UPDATE outreach_queue AS first SET held=1,status='draft',dispatch_mode=NULL,approval_at=NULL,error='Ancienne relance reprise · vérifiez le brouillon'
WHERE first.kind='follow7' AND first.status='cancelled' AND first.error='Relance remplacée'
  AND EXISTS (SELECT 1 FROM outreach_queue second WHERE second.parent_id=first.parent_id AND second.kind='follow21'
    AND second.status IN ('draft','approved'));

UPDATE outreach_queue AS second SET status='cancelled',dispatch_mode=NULL,error='Deuxième relance à recréer après le premier envoi'
WHERE second.kind='follow21' AND second.status IN ('draft','approved') AND EXISTS
  (SELECT 1 FROM outreach_queue first WHERE first.parent_id=second.parent_id AND first.kind='follow7' AND first.status='draft'
    AND first.error='Ancienne relance reprise · vérifiez le brouillon');

DROP TRIGGER draft_ready;
CREATE TRIGGER draft_ready AFTER INSERT ON outreach_queue
WHEN NEW.supplier_id IS NOT NULL AND NEW.status='draft' AND NEW.kind NOT IN ('follow7','follow21')
BEGIN
  INSERT INTO notifications(title,route) VALUES (
    CASE WHEN NEW.kind<>'reply' AND (SELECT mode FROM settings WHERE id=1)='automatic'
      THEN 'Brouillon automatique · ' ELSE 'À valider · ' END || NEW.recipient,'/messagerie');
END;

CREATE TRIGGER followup_due AFTER INSERT ON outreach_queue
WHEN NEW.kind IN ('follow7','follow21') AND NEW.status='draft'
  AND (SELECT followup_notifications FROM settings WHERE id=1)=1
BEGIN
  INSERT INTO notifications(title,route) VALUES('Fournisseur à relancer','/messagerie?vue=followups');
END;
