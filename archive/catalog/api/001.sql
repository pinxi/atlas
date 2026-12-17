CREATE TABLE IF NOT EXISTS revisions(id text PRIMARY KEY, body jsonb NOT NULL, scale boolean NOT NULL DEFAULT false);
CREATE TABLE IF NOT EXISTS relationships(id text PRIMARY KEY, source text REFERENCES revisions, target text REFERENCES revisions, kind text NOT NULL, label text NOT NULL);
CREATE INDEX IF NOT EXISTS by_source ON relationships(source);
CREATE TABLE IF NOT EXISTS roles(contract text, role text, revision text REFERENCES revisions, PRIMARY KEY(contract,role));
CREATE TABLE IF NOT EXISTS outbox(seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ids text[] NOT NULL);
CREATE TABLE IF NOT EXISTS projection(singleton boolean PRIMARY KEY CHECK(singleton), checkpoint bigint NOT NULL);
INSERT INTO projection VALUES(true,-1) ON CONFLICT DO NOTHING;

ALTER TABLE revisions ADD COLUMN IF NOT EXISTS modeled boolean NOT NULL DEFAULT false;
ALTER TABLE relationships ADD COLUMN IF NOT EXISTS usage boolean NOT NULL DEFAULT false;
ALTER TABLE relationships ADD COLUMN IF NOT EXISTS properties jsonb;
CREATE TABLE IF NOT EXISTS architecture_contexts(id text PRIMARY KEY, body jsonb NOT NULL);
ALTER TABLE projection ADD COLUMN IF NOT EXISTS model_version integer NOT NULL DEFAULT 0;
