CREATE TABLE ticket_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  board_id uuid REFERENCES boards(id) ON DELETE CASCADE,
  ticket_id uuid REFERENCES tickets(id) ON DELETE CASCADE,
  pipeline_id uuid NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE,
  key text NOT NULL,
  config jsonb NOT NULL,
  CONSTRAINT ticket_actions_scope CHECK (num_nonnulls(board_id, ticket_id) = 1),
  UNIQUE (board_id, key),
  UNIQUE (ticket_id, key)
);
--> statement-breakpoint
CREATE INDEX ticket_actions_pipeline_idx ON ticket_actions(pipeline_id);
--> statement-breakpoint
ALTER TABLE pipeline_runs ADD COLUMN action_id uuid, ADD COLUMN action_label text;
--> statement-breakpoint
CREATE INDEX pipeline_runs_action_idx ON pipeline_runs(ticket_id, action_id, created_at DESC) WHERE action_id IS NOT NULL;
