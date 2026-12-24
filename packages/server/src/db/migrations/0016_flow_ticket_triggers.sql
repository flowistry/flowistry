ALTER TABLE "pipeline_runs" ADD COLUMN "source_event" text;--> statement-breakpoint
-- Only change editable flows. Old queued runs and their graph snapshots still
-- execute as before. Keep node IDs, custom fields and wires on existing sources.
UPDATE pipelines p SET revision = revision + 1, graph = jsonb_set(graph, '{nodes}',
  CASE WHEN graph @> '{"nodes":[{"kind":"trigger"}]}'::jsonb THEN (
    SELECT jsonb_agg(CASE WHEN n->>'kind' = 'trigger' THEN
      n || jsonb_build_object('kind', 'ticket.created',
        'label', CASE WHEN n->>'label' = 'Manual input' THEN 'Ticket created' ELSE n->>'label' END,
        'fields', CASE WHEN jsonb_array_length(n->'fields') > 0 THEN n->'fields'
                       ELSE '[{"id":"text","name":"text","type":"text"}]'::jsonb END)
      ELSE n END ORDER BY pos)
    FROM jsonb_array_elements(p.graph->'nodes') WITH ORDINALITY AS nodes(n, pos)
  ) ELSE (graph->'nodes') || jsonb_build_array(jsonb_build_object(
    'id', gen_random_uuid(), 'kind', 'ticket.created', 'label', 'Ticket created', 'x', 10, 'y', 130))
  END)
WHERE trigger_event = 'ticket.created';
--> statement-breakpoint
ALTER TABLE "pipelines" DROP COLUMN "trigger_event";
