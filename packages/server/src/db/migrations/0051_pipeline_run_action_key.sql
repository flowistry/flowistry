ALTER TABLE "pipeline_runs" ADD COLUMN "action_key" text;
--> statement-breakpoint
-- Preserve the key for actions already in the queue when the runner is updated.
UPDATE "pipeline_runs" AS r
SET "action_key" = a.key
FROM "ticket_actions" AS a
WHERE r.action_id = a.id AND r.status = 'queued';
