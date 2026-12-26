-- Drafts retain the production architecture. Adoption records a complete
-- selection and its agreement atomically, without rewriting older revisions.
CREATE TABLE IF NOT EXISTS atlas_decisions (
 body jsonb NOT NULL CHECK (jsonb_typeof(body->'current') = 'object'),
 sequence bigint GENERATED ALWAYS AS ((body->>'sequence')::bigint) STORED,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (sequence),
 CHECK (sequence > 0)
);
