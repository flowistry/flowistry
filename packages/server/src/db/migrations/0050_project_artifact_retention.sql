ALTER TABLE "projects" ADD COLUMN "artifact_retention" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "projects" AS p
SET "artifact_retention" = (s.settings->>'keepVersions')::integer
FROM "ticket_field_settings" AS s
WHERE s.project_id = p.id AND (s.settings->>'keepVersions')::integer > 0;
--> statement-breakpoint
-- Keep every field in place, including its id, type, group and default. Ticket values are keyed by field key.
UPDATE "ticket_field_settings" AS s
SET "settings" = jsonb_set(
  s.settings - 'dynamic' - 'keepVersions',
  '{fields}',
  COALESCE((
    SELECT jsonb_agg(entry.field - 'dynamic' ORDER BY entry.ordinality)
    FROM jsonb_array_elements(s.settings->'fields') WITH ORDINALITY AS entry(field, ordinality)
  ), '[]'::jsonb)
);
