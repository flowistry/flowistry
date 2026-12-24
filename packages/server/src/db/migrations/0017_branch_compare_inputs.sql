-- If / else became a two-input comparison node: its ports are `input1` and `input2`.
-- Rename them in editable flows and in the immutable snapshots of past runs; node IDs,
-- positions and every other node keep their wiring.
UPDATE pipelines SET graph = jsonb_set(graph, '{edges}', coalesce((
  SELECT jsonb_agg(CASE WHEN branch.id IS NOT NULL AND e->>'toPort' = 'text' THEN e - 'toPort' || '{"toPort":"input1"}'::jsonb
                        WHEN branch.id IS NOT NULL AND e->>'toPort' = 'compare' THEN e - 'toPort' || '{"toPort":"input2"}'::jsonb
                        ELSE e END ORDER BY pos)
    FROM jsonb_array_elements(graph->'edges') WITH ORDINALITY AS edges(e, pos)
    LEFT JOIN LATERAL (SELECT n->>'id' AS id FROM jsonb_array_elements(graph->'nodes') AS n
                       WHERE n->>'id' = e->>'to' AND n->>'kind' = 'branch') branch ON true
  ), '[]'::jsonb))
WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(graph->'nodes') AS n WHERE n->>'kind' = 'branch');
--> statement-breakpoint
UPDATE pipeline_runs SET graph = jsonb_set(graph, '{edges}', coalesce((
  SELECT jsonb_agg(CASE WHEN branch.id IS NOT NULL AND e->>'toPort' = 'text' THEN e - 'toPort' || '{"toPort":"input1"}'::jsonb
                        WHEN branch.id IS NOT NULL AND e->>'toPort' = 'compare' THEN e - 'toPort' || '{"toPort":"input2"}'::jsonb
                        ELSE e END ORDER BY pos)
    FROM jsonb_array_elements(graph->'edges') WITH ORDINALITY AS edges(e, pos)
    LEFT JOIN LATERAL (SELECT n->>'id' AS id FROM jsonb_array_elements(graph->'nodes') AS n
                       WHERE n->>'id' = e->>'to' AND n->>'kind' = 'branch') branch ON true
  ), '[]'::jsonb))
WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(graph->'nodes') AS n WHERE n->>'kind' = 'branch');
