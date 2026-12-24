-- Merged the "textarea" field type into "text": it was the same value, only a taller box.
UPDATE "pipelines" SET "graph" = jsonb_set("graph", '{nodes}', (
	SELECT jsonb_agg(
		CASE WHEN n -> 'fields' IS NOT NULL THEN
			jsonb_set(n, '{fields}', (
				SELECT jsonb_agg(CASE WHEN f #>> '{type}' = 'textarea' THEN jsonb_set(f, '{type}', '"text"'::jsonb) ELSE f END ORDER BY ford)
				FROM jsonb_array_elements(n -> 'fields') WITH ORDINALITY AS fld(f, ford)))
		ELSE n END
		ORDER BY nord)
	FROM jsonb_array_elements("graph" -> 'nodes') WITH ORDINALITY AS nd(n, nord)))
WHERE "graph" -> 'nodes' @> '[{"kind":"trigger"}]';
--> statement-breakpoint
UPDATE "pipeline_runs" SET "graph" = jsonb_set("graph", '{nodes}', (
	SELECT jsonb_agg(
		CASE WHEN n -> 'fields' IS NOT NULL THEN
			jsonb_set(n, '{fields}', (
				SELECT jsonb_agg(CASE WHEN f #>> '{type}' = 'textarea' THEN jsonb_set(f, '{type}', '"text"'::jsonb) ELSE f END ORDER BY ford)
				FROM jsonb_array_elements(n -> 'fields') WITH ORDINALITY AS fld(f, ford)))
		ELSE n END
		ORDER BY nord)
	FROM jsonb_array_elements("graph" -> 'nodes') WITH ORDINALITY AS nd(n, nord)))
WHERE "graph" -> 'nodes' @> '[{"kind":"trigger"}]';
