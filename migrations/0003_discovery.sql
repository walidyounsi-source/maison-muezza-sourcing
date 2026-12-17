CREATE TABLE products (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, brand TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '', ean TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL, observed_at TEXT NOT NULL,
  UNIQUE(source_url,name,brand,reference)
);
CREATE INDEX product_brand ON products(brand,observed_at);
