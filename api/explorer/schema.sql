-- Drafts retain the production architecture. Adoption records a complete
-- selection and its agreement atomically, without rewriting older revisions.
CREATE TABLE IF NOT EXISTS atlas_decisions (
 body jsonb NOT NULL CHECK (jsonb_typeof(body->'current') = 'object'),
 sequence bigint GENERATED ALWAYS AS ((body->>'sequence')::bigint) STORED,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (sequence),
 CHECK (sequence > 0)
);

-- Work has its own versions. A task update must never invalidate a Contract
-- preview or write into the architecture journal.
CREATE SEQUENCE IF NOT EXISTS atlas_work_number;
CREATE TABLE IF NOT EXISTS atlas_work (
 id text GENERATED ALWAYS AS (body->>'id') STORED PRIMARY KEY,
 kind text NOT NULL CHECK (kind IN ('objective', 'task')),
 body jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS atlas_work_activity (
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 request_id text GENERATED ALWAYS AS (body->>'requestId') STORED UNIQUE NOT NULL,
 item_id text GENERATED ALWAYS AS (body->'item'->>'id') STORED NOT NULL REFERENCES atlas_work(id),
 version integer GENERATED ALWAYS AS ((body->'item'->>'version')::integer) STORED NOT NULL,
 request jsonb NOT NULL,
 body jsonb NOT NULL,
 UNIQUE (item_id, version)
);

-- Agent runs share the work items' backup and reset. They never enter the
-- architecture journal or graph.
CREATE SEQUENCE IF NOT EXISTS atlas_run_number;
CREATE TABLE IF NOT EXISTS atlas_runs (
 id text GENERATED ALWAYS AS (body->>'id') STORED PRIMARY KEY,
 body jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS atlas_run_activity (
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 request_id text GENERATED ALWAYS AS (request->>'requestId') STORED UNIQUE NOT NULL,
 run_id text GENERATED ALWAYS AS (run->>'id') STORED NOT NULL REFERENCES atlas_runs(id),
 version integer GENERATED ALWAYS AS ((run->>'version')::integer) STORED NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 request jsonb NOT NULL,
 run jsonb NOT NULL,
 UNIQUE (run_id, version)
);
