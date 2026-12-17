-- Existing applications (including the optional scale set) keep their exact pins.
-- Refresh projected outgoing links for every source whose relationship changed.
WITH renamed AS (
  UPDATE relationships
  SET kind='pinsVariant', id=replace(id, '"/uses/"', '"/pinsVariant/"')
  WHERE kind='uses' RETURNING source
), lineage AS (
  INSERT INTO relationships(id,source,target,kind,label)
  SELECT to_json(id)::text || '/derivedFrom/"Previous revision"/' || to_json(body->>'derivedFrom')::text,
         id,body->>'derivedFrom','derivedFrom','Previous revision'
  FROM revisions r
  WHERE body->>'derivedFrom' IS NOT NULL AND NOT EXISTS
    (SELECT 1 FROM relationships e WHERE e.source=r.id AND e.kind='derivedFrom')
  RETURNING source
)
INSERT INTO outbox(ids)
SELECT array_agg(source) FROM (SELECT source FROM renamed UNION SELECT source FROM lineage) changed
HAVING count(*)>0;
