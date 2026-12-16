CREATE VIEW supplier_opportunity_scores AS
WITH evidence AS (
  SELECT s.id,s.confidence,s.risk,
    (SELECT min(b.priority) FROM brands b WHERE b.active=1 AND
      instr(','||lower(replace(s.brands,', ',','))||',',','||lower(b.name)||',')>0) brand_priority,
    nullif(trim(json_extract(s.details,'$.priceEvidence')),'') price_evidence,
    nullif(trim(json_extract(s.details,'$.moq')),'') moq,
    nullif(trim(json_extract(s.details,'$.recurrence')),'') recurrence,
    lower(trim(json_extract(s.details,'$.shipsFrance'))) shipping,
    s.country, nullif(trim(json_extract(s.details,'$.provenance')),'') provenance,
    (EXISTS (SELECT 1 FROM opportunities o WHERE o.supplier_id=s.id AND o.kind='lot' AND o.confirmed=1)) confirmed_lot
  FROM suppliers s
), points AS (
  SELECT *,
    CASE brand_priority WHEN 1 THEN 30 WHEN 2 THEN 25 WHEN 3 THEN 21 WHEN 4 THEN 16 ELSE 0 END brand_points,
    CASE WHEN price_evidence IS NOT NULL THEN 15 ELSE 0 END + 10*confirmed_lot price_points,
    cast(confidence*0.15 AS INTEGER) trust_points,
    CASE WHEN moq IS NOT NULL THEN 5 ELSE 0 END moq_points,
    CASE WHEN country='FR' THEN 5 WHEN country IN ('BE','DE','ES','IT','NL','PT','LU','AT','PL','CZ','DK','SE','FI','NO','IS','GR') THEN 3 ELSE 0 END
      + CASE WHEN shipping='oui' THEN 5 ELSE 0 END logistics_points,
    CASE WHEN lower(recurrence)='oui' THEN 10 ELSE 0 END recurrence_points
  FROM evidence
)
SELECT id,brand_points+price_points+trust_points+moq_points+logistics_points+recurrence_points opportunity_score,
  brand_points,price_points,trust_points,moq_points,logistics_points,recurrence_points,
  price_evidence IS NOT NULL OR confirmed_lot price_known, moq IS NOT NULL moq_known,
  coalesce(shipping IN ('oui','non'),0) logistics_known,
  coalesce(lower(recurrence) IN ('oui','non'),0) recurrence_known,
  provenance IS NOT NULL provenance_known
FROM points;
ALTER TABLE settings ADD COLUMN opportunity_threshold INTEGER NOT NULL DEFAULT 0 CHECK(opportunity_threshold BETWEEN 0 AND 100);
CREATE INDEX opportunities_supplier_kind ON opportunities(supplier_id,kind,confirmed);
