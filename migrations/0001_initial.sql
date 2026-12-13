PRAGMA foreign_keys=ON;

-- Each deployment hosts one isolated organization. Provision a separate D1
-- binding and Worker for another organization. Neither role can access D1 directly.
CREATE TABLE organizations (id TEXT PRIMARY KEY, name TEXT NOT NULL);
INSERT INTO organizations VALUES ('muezza', 'Maison Muezza');

CREATE TABLE users (
  role TEXT PRIMARY KEY CHECK(role IN ('admin','manager')),
  organization_id TEXT NOT NULL REFERENCES organizations(id), label TEXT NOT NULL
);
INSERT INTO users VALUES ('admin','muezza','WAi Lab'), ('manager','muezza','Maison Muezza');

CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL DEFAULT 'manual'
    CHECK(mode IN ('manual','review','automatic')),
  sending_paused INTEGER NOT NULL DEFAULT 1, automation_paused INTEGER NOT NULL DEFAULT 0,
  max_new INTEGER NOT NULL DEFAULT 5 CHECK(max_new BETWEEN 1 AND 5),
  max_mail INTEGER NOT NULL DEFAULT 10 CHECK(max_mail BETWEEN 1 AND 10),
  cycles INTEGER NOT NULL DEFAULT 2 CHECK(cycles IN (1,2)),
  signature TEXT NOT NULL DEFAULT 'L’équipe Maison Muezza',
  countries TEXT NOT NULL DEFAULT 'FR,BE,DE,IT,ES,PT,NL,LU,PL,CZ,AT,GR,DK,SE,FI,NO,IS,GB,US',
  target_price REAL, focus TEXT NOT NULL DEFAULT '',
  send_fault TEXT, gmail_checked_at TEXT, gmail_test_at TEXT
);
INSERT INTO settings (id) VALUES (1);

CREATE TABLE brands (id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  priority INTEGER NOT NULL CHECK(priority BETWEEN 1 AND 4), active INTEGER NOT NULL DEFAULT 1,
  ranges TEXT NOT NULL DEFAULT '', evidence TEXT NOT NULL DEFAULT '');
INSERT INTO brands VALUES
 ('nuxe','Nuxe',1,1,'Rêve de Miel,Huile Prodigieuse,Very Rose,Nuxuriance,Super Serum,Crème Fraîche de Beauté,Nuxe Sun,Nuxe Men,Hôtels et spas,Miniatures,Formats voyage,Coffrets,Déstockage',''),
 ('caudalie','Caudalie',2,1,'',''),('garancia','Garancia',2,1,'',''),('filorga','Filorga',2,1,'',''),
 ('lrp','La Roche-Posay',3,1,'',''),('vichy','Vichy',3,1,'',''),('cerave','CeraVe',3,1,'',''),
 ('skinceuticals','SkinCeuticals',3,1,'',''),('lancome','Lancôme',3,1,'',''),('kiehls','Kiehl''s',3,1,'',''),
 ('biotherm','Biotherm',3,1,'',''),('loreal','L''Oréal Paris',3,1,'',''),('garnier','Garnier',3,1,'',''),
 ('maybelline','Maybelline',3,1,'',''),('nyx','NYX Professional Makeup',3,1,'',''),
 ('kerastase','Kérastase',3,1,'',''),('redken','Redken',3,1,'',''),('matrix','Matrix',3,1,'',''),
 ('lorealp','L''Oréal Professionnel',3,1,'',''),('bioderma','Bioderma',4,1,'',''),('avene','Avène',4,1,'',''),
 ('uriage','Uriage',4,1,'',''),('svr','SVR',4,1,'',''),('embryolisse','Embryolisse',4,1,'',''),
 ('lierac','Lierac',4,1,'',''),('payot','Payot',4,1,'',''),('clarins','Clarins',4,1,'',''),
 ('clinique','Clinique',4,1,'',''),('estee','Estée Lauder',4,1,'',''),('erborian','Erborian',4,1,'',''),
 ('eucerin','Eucerin',4,1,'',''),('weleda','Weleda',4,1,'',''),('rituals','Rituals',4,1,'','');

CREATE TABLE suppliers (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, legal_name TEXT NOT NULL DEFAULT '',
  legal_key TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '', domain TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
  registry TEXT NOT NULL DEFAULT '', brands TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Découvert',
  favorite INTEGER NOT NULL DEFAULT 0, published INTEGER NOT NULL DEFAULT 0,
  details TEXT NOT NULL DEFAULT '{}', score INTEGER NOT NULL, confidence INTEGER NOT NULL,
  risk INTEGER NOT NULL, reasons TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX supplier_domain ON suppliers(domain) WHERE domain<>'';
CREATE UNIQUE INDEX supplier_email ON suppliers(email) WHERE email<>'';
CREATE UNIQUE INDEX supplier_registry ON suppliers(country,registry) WHERE registry<>'';
CREATE UNIQUE INDEX supplier_legal ON suppliers(country,legal_key) WHERE legal_key<>'';
CREATE INDEX supplier_status ON suppliers(status,created_at);
CREATE TABLE supplier_sources (
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  url TEXT NOT NULL, checked_at TEXT NOT NULL, excerpt TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(supplier_id,url)
);

CREATE TABLE search_strategies (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('registry','html','rss','sitemap','directory')),
  url TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1, permission TEXT NOT NULL,
  last_at TEXT, last_error TEXT, cooldown_until TEXT, hits INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0, etag TEXT
);
CREATE TABLE search_queries (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES search_strategies(id), query TEXT NOT NULL,
  country TEXT NOT NULL, language TEXT NOT NULL, attempted_at TEXT NOT NULL, hits INTEGER NOT NULL DEFAULT 0,
  error TEXT, UNIQUE(source_id,query,country)
);
CREATE TABLE search_results (
  id TEXT PRIMARY KEY, url TEXT NOT NULL UNIQUE, title TEXT NOT NULL, excerpt TEXT NOT NULL DEFAULT '',
  supplier_id TEXT REFERENCES suppliers(id), source_id TEXT REFERENCES search_strategies(id) ON DELETE SET NULL,
  state TEXT NOT NULL DEFAULT 'À explorer', created_at TEXT NOT NULL
);
CREATE TABLE agent_runs (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, state TEXT NOT NULL, started_at TEXT NOT NULL,
  finished_at TEXT, detail TEXT NOT NULL DEFAULT '', found INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE leases (id TEXT PRIMARY KEY, token TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE quota_usage (
  day TEXT NOT NULL, unit TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(day,unit)
);

CREATE TABLE gmail_connection (
  id INTEGER PRIMARY KEY CHECK(id=1), account TEXT NOT NULL, ciphertext TEXT NOT NULL,
  connected_at TEXT NOT NULL
);
CREATE TABLE oauth_states (id TEXT PRIMARY KEY, ciphertext TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE suppression_list (
  kind TEXT NOT NULL CHECK(kind IN ('email','domain','supplier')), value TEXT NOT NULL,
  reason TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(kind,value)
);
CREATE TABLE outreach_queue (
  id TEXT PRIMARY KEY, supplier_id TEXT REFERENCES suppliers(id), parent_id TEXT REFERENCES outreach_queue(id),
  recipient TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('initial','follow7','follow21','reply','test','report')),
  subject TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL,
  scheduled_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  sent_at TEXT, gmail_id TEXT, gmail_thread TEXT, error TEXT, approval_at TEXT
);
CREATE UNIQUE INDEX initial_per_supplier ON outreach_queue(supplier_id) WHERE kind='initial';
CREATE UNIQUE INDEX one_followup_of_kind ON outreach_queue(supplier_id,kind) WHERE kind IN ('follow7','follow21');
CREATE INDEX outreach_due ON outreach_queue(status,scheduled_at);
CREATE TABLE email_threads (
  gmail_id TEXT PRIMARY KEY, supplier_id TEXT NOT NULL REFERENCES suppliers(id), updated_at TEXT NOT NULL,
  checked_at TEXT, replied_at TEXT
);
CREATE TABLE email_messages (
  gmail_id TEXT PRIMARY KEY, gmail_thread TEXT NOT NULL REFERENCES email_threads(gmail_id),
  sender TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
  classification TEXT NOT NULL, received_at TEXT NOT NULL, reviewed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE compliance_checks (
  owner_type TEXT NOT NULL CHECK(owner_type IN ('supplier','opportunity')), owner_id TEXT NOT NULL,
  item TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('unknown','verified','risk')),
  evidence TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL, PRIMARY KEY(owner_type,owner_id,item)
);
CREATE TABLE documents (
  id TEXT PRIMARY KEY, supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL, state TEXT NOT NULL, excerpt TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE quotations (
  id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  brand TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', reference TEXT NOT NULL DEFAULT '',
  ean TEXT NOT NULL DEFAULT '', capacity TEXT NOT NULL DEFAULT '', quantity REAL, unit_price REAL,
  currency TEXT NOT NULL DEFAULT '', vat REAL, moq REAL, freight REAL, expires TEXT NOT NULL DEFAULT '',
  terms TEXT NOT NULL DEFAULT ''
);
CREATE INDEX quote_ean ON quotations(ean);
CREATE INDEX quote_reference ON quotations(brand,reference);
CREATE TABLE opportunities (
  id TEXT PRIMARY KEY, supplier_id TEXT NOT NULL REFERENCES suppliers(id),
  title TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('lot','partner')), confirmed INTEGER NOT NULL DEFAULT 0,
  facts TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE reports (
  id TEXT PRIMARY KEY, period TEXT NOT NULL, from_at TEXT NOT NULL, through_at TEXT NOT NULL,
  payload TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX audit_date ON audit_logs(created_at);
ALTER TABLE outreach_queue ADD COLUMN dispatch_day TEXT;
CREATE INDEX outreach_dispatch ON outreach_queue(dispatch_day,kind);
