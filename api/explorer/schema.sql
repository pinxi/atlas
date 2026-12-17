CREATE TABLE IF NOT EXISTS atlas_records (
 body jsonb NOT NULL CHECK (jsonb_typeof(body)='object'),
 kind text GENERATED ALWAYS AS (body->>'kind') STORED,
 id text GENERATED ALWAYS AS (body->>'id') STORED,
 version text GENERATED ALWAYS AS (body->>'version') STORED,
 PRIMARY KEY(kind,id,version)
);

CREATE UNIQUE INDEX IF NOT EXISTS atlas_current_revision
 ON atlas_records(kind,id) WHERE body#>>'{lifecycle,current}' = 'true';

-- Append one event per atomic promotion. Each contains the complete set of
-- responsibility → source pins for deterministic historical reads.
CREATE TABLE IF NOT EXISTS atlas_production (
 sequence bigint PRIMARY KEY,
 effective_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 contract text NOT NULL,
 state text NOT NULL,
 previous jsonb NOT NULL,
 selections jsonb NOT NULL CHECK (jsonb_typeof(selections)='object')
);
