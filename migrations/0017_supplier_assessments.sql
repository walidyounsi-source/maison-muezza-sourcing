CREATE TABLE supplier_verifications (
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  criterion TEXT NOT NULL CHECK (criterion IN ('registry','legal','vat','contact','trustpilot','google','b2b','delivery','authenticity','fraud')),
  provider TEXT NOT NULL CHECK (provider IN ('manual','registry')),
  state TEXT NOT NULL CHECK (state IN ('verified','unknown','unavailable','concern','critical')),
  source_url TEXT NOT NULL,
  note TEXT NOT NULL,
  observed_on TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  occurrences INTEGER NOT NULL DEFAULT 1 CHECK (occurrences BETWEEN 1 AND 100),
  subject TEXT NOT NULL,
  PRIMARY KEY (supplier_id,criterion,provider)
);

CREATE VIEW supplier_verification_subjects AS
SELECT id,country||'|'||registry||'|'||coalesce(nullif(legal_key,''),name) AS registry_subject,
  country||'|'||registry||'|'||coalesce(nullif(legal_key,''),name)||'|'||domain AS subject,
  domain||'|'||email AS contact_subject,
  country||'|'||coalesce(json_extract(details,'$.vat'),'') AS vat_subject FROM suppliers;

CREATE VIEW supplier_verification_evidence AS
SELECT v.*, v.subject=CASE v.criterion WHEN 'registry' THEN x.registry_subject WHEN 'contact' THEN x.contact_subject
  WHEN 'vat' THEN x.vat_subject ELSE x.subject END AND v.checked_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-180 days')
  AND v.observed_on>=date('now','-180 days') AS current
FROM supplier_verifications v JOIN supplier_verification_subjects x ON x.id=v.supplier_id;

CREATE VIEW supplier_assessments AS
WITH checks AS (
  SELECT supplier_id,criterion,
    max(state='verified' AND current) verified,
    max(state='critical') critical,
    max(state='concern') concern,
    max(CASE WHEN state='concern' THEN
      CASE WHEN criterion IN ('trustpilot','google','b2b','delivery') THEN
        CASE WHEN observed_on>=date('now','-90 days') THEN 8+CASE WHEN occurrences>=2 THEN 14 ELSE 0 END ELSE 4 END
      ELSE 30 END ELSE 0 END) concern_points
  FROM supplier_verification_evidence GROUP BY supplier_id,criterion
), summary AS (
  SELECT supplier_id,sum(verified AND NOT critical AND NOT concern) verified_count,max(critical) critical,
    sum(concern) concerns,
    sum(CASE WHEN verified AND NOT critical AND NOT concern THEN CASE criterion
      WHEN 'registry' THEN 25 WHEN 'legal' THEN 10 WHEN 'vat' THEN 10 WHEN 'contact' THEN 20
      WHEN 'trustpilot' THEN 5 WHEN 'google' THEN 5 WHEN 'b2b' THEN 10 WHEN 'delivery' THEN 5
      WHEN 'authenticity' THEN 10 ELSE 0 END ELSE 0 END) confidence,
    sum(concern_points) concern_points,
    max(criterion='registry' AND verified AND NOT critical AND NOT concern) identity_verified,
    max(criterion='contact' AND verified AND NOT critical AND NOT concern) contact_verified
  FROM checks GROUP BY supplier_id
), assessment AS (
  SELECT s.id,coalesce(v.confidence,0) confidence,coalesce(v.verified_count,0) verified_count,
    coalesce(v.critical,0) critical,coalesce(v.concerns,0) concerns,
    CASE WHEN coalesce(v.critical,0)=1 THEN 100 ELSE min(100,s.risk+coalesce(v.concern_points,0)) END risk,
    coalesce(v.identity_verified,0) identity_verified,coalesce(v.contact_verified,0) contact_verified,
    max(s.updated_at,coalesce((SELECT max(e.checked_at) FROM supplier_verifications e WHERE e.supplier_id=s.id),'')) AS version,
    EXISTS (SELECT 1 FROM compliance_checks c WHERE c.owner_type='supplier' AND c.owner_id=s.id AND c.state='risk') compliance_risk
  FROM suppliers s LEFT JOIN summary v ON v.supplier_id=s.id
)
SELECT *, identity_verified=1 AND contact_verified=1 AND concerns=0 AND critical=0 AND risk<60 AND compliance_risk=0 AS auto_verified,
  CASE WHEN critical THEN 'Risque critique'
    WHEN risk>=60 OR compliance_risk THEN 'Risque élevé'
    WHEN concerns>0 OR risk>=35 THEN 'Vigilance recommandée'
    WHEN confidence>=75 THEN 'Fiabilité élevée'
    WHEN confidence>=45 THEN 'Fiabilité satisfaisante'
    ELSE 'Informations insuffisantes' END AS level
FROM assessment;

DROP VIEW supplier_opportunity_scores;
CREATE VIEW supplier_opportunity_scores AS
WITH evidence AS (
  SELECT s.id,
    (SELECT min(b.priority) FROM brands b WHERE b.active=1 AND
      instr(','||lower(replace(s.brands,', ',','))||',',','||lower(b.name)||',')>0) brand_priority,
    nullif(trim(json_extract(s.details,'$.priceEvidence')),'') price_evidence,
    nullif(trim(json_extract(s.details,'$.moq')),'') moq,
    lower(trim(json_extract(s.details,'$.recurrence'))) recurrence,
    lower(trim(json_extract(s.details,'$.shipsFrance'))) shipping,
    s.country, s.category, nullif(trim(json_extract(s.details,'$.provenance')),'') provenance,
    (EXISTS (SELECT 1 FROM opportunities o WHERE o.supplier_id=s.id AND o.kind='lot' AND o.confirmed=1)) confirmed_lot
  FROM suppliers s
), points AS (
  SELECT *,
    CASE brand_priority WHEN 1 THEN 30 WHEN 2 THEN 25 WHEN 3 THEN 21 WHEN 4 THEN 16 ELSE 0 END brand_points,
    CASE WHEN price_evidence IS NOT NULL THEN 15 ELSE 0 END + 15*confirmed_lot price_points,
    CASE WHEN moq IS NOT NULL THEN 10 ELSE 0 END moq_points,
    CASE WHEN country='FR' THEN 5 WHEN country IN ('BE','DE','ES','IT','NL','PT','LU','AT','PL','CZ','DK','SE','FI','NO','IS','GR','IE','EE','LV','LT','HU','RO','BG','HR','SI','SK','MT','CY','LI') THEN 3 ELSE 0 END
      + CASE WHEN shipping='oui' THEN 5 ELSE 0 END logistics_points,
    CASE WHEN recurrence='oui' THEN 10 ELSE 0 END recurrence_points,
    CASE WHEN category IN ('Grossiste','Distributeur officiel','Déstockeur','Importateur / exportateur','Fabricant','Centrale / groupement') THEN 10 ELSE 0 END business_points
  FROM evidence
)
SELECT id,brand_points+price_points+moq_points+logistics_points+recurrence_points+business_points opportunity_score,
  brand_points,price_points,moq_points,logistics_points,recurrence_points,business_points,
  price_evidence IS NOT NULL OR confirmed_lot price_known, moq IS NOT NULL moq_known,
  coalesce(shipping IN ('oui','non'),0) logistics_known,
  coalesce(recurrence IN ('oui','non'),0) recurrence_known,
  provenance IS NOT NULL provenance_known
FROM points;
