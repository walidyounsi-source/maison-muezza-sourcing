INSERT OR IGNORE INTO search_strategies(id,name,kind,url,permission) VALUES
 ('fr-lots','France · Déstockage et lots beauté','registry','https://recherche-entreprises.api.gouv.fr/search?q=destockage&activite_principale=46.45Z','Annuaire des Entreprises · activité 46.45Z'),
 ('no-beauty','Norvège · Grossistes beauté','registry','https://data.brreg.no/enhetsregisteret/api/enheter?naeringskode=46.450&organisasjonsform=AS&konkurs=false&underAvvikling=false&size=4','Brønnøysundregistrene · données ouvertes NLOD · 46.450'),
 ('fi-beauty','Finlande · Grossistes beauté','registry','https://avoindata.prh.fi/opendata-ytj-api/v3/companies?mainBusinessLine=46450','PRH · données ouvertes YTJ · 46450');
CREATE TRIGGER gmail_fault_notice AFTER UPDATE OF send_fault ON settings
WHEN NEW.send_fault IS NOT NULL AND NEW.send_fault IS NOT OLD.send_fault
BEGIN
 INSERT INTO notifications(title,route) VALUES ('Envois suspendus · '||NEW.send_fault,'/parametres?section=gmail');
END;
CREATE INDEX source_evidence_date ON supplier_sources(checked_at);
