ALTER TABLE search_results ADD COLUMN lot_kinds TEXT NOT NULL DEFAULT '[]';
ALTER TABLE search_results ADD COLUMN resale_signal TEXT CHECK (resale_signal IN ('review','restriction'));
ALTER TABLE search_results ADD COLUMN lot_observed_at TEXT;
ALTER TABLE search_results ADD COLUMN lot_evidence TEXT;
ALTER TABLE search_results ADD COLUMN lot_source_id TEXT REFERENCES search_strategies(id) ON DELETE SET NULL;
CREATE INDEX search_results_lot_date ON search_results(lot_observed_at DESC,id) WHERE lot_observed_at IS NOT NULL;
