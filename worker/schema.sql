CREATE TABLE IF NOT EXISTS analyses (
  id TEXT PRIMARY KEY,
  published INTEGER NOT NULL DEFAULT 0,
  summary TEXT NOT NULL,
  data TEXT NOT NULL,
  updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS analyses_published ON analyses (published, updated);
