-- Remove the user-facing field history feature and its storage. Keep the minimal
-- last-change provenance needed to detect concurrent field writes after dispatch.
ALTER TABLE tickets ADD COLUMN fields_changed_at timestamptz, ADD COLUMN fields_changed_run_id uuid;
--> statement-breakpoint
UPDATE tickets t
SET fields_changed_at = h.created_at, fields_changed_run_id = h.run_id
FROM (
  SELECT DISTINCT ON (ticket_id) ticket_id, created_at, run_id
  FROM ticket_field_history
  ORDER BY ticket_id, revision DESC
) h
WHERE t.id = h.ticket_id;
--> statement-breakpoint
DROP TABLE ticket_field_history;
