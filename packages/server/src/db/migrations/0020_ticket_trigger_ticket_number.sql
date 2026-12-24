-- Rename only built-in ticket-event outputs. Destination ports (including template
-- variables), manual trigger fields and explicitly configured source fields keep their names.
WITH sources AS (
  SELECT p.id, n->>'id' AS node_id
  FROM pipelines p, jsonb_array_elements(p.graph->'nodes') n
  WHERE n->>'kind' IN ('ticket.any','ticket.created','ticket.updated','ticket.moved','ticket.deleted')
    AND coalesce(jsonb_array_length(n->'fields'), 0) = 0
), rewired AS (
  SELECT p.id, jsonb_agg(CASE WHEN s.node_id IS NOT NULL
    THEN jsonb_set(e, '{fromPort}', '"ticketNumber"') ELSE e END ORDER BY pos) AS edges
  FROM pipelines p CROSS JOIN LATERAL jsonb_array_elements(p.graph->'edges') WITH ORDINALITY AS edges(e, pos)
  LEFT JOIN sources s ON s.id = p.id AND s.node_id = e->>'from' AND e->>'fromPort' = 'number'
  GROUP BY p.id HAVING count(s.node_id) > 0
)
UPDATE pipelines p SET graph = jsonb_set(p.graph, '{edges}', r.edges), revision = p.revision + 1
FROM rewired r WHERE p.id = r.id;
