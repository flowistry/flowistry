-- A previously manual graph with event sources must not start listening after the upgrade.
CREATE TYPE pipeline_state_next AS ENUM ('enabled', 'disabled');
--> statement-breakpoint
ALTER TABLE pipelines ALTER COLUMN state DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE pipelines ALTER COLUMN state TYPE pipeline_state_next USING (
  CASE
    WHEN state::text = 'active' THEN 'enabled'
    WHEN state::text = 'manual' AND NOT jsonb_path_exists(graph, '$.nodes[*] ? (
      @.kind == "ticket.created" || @.kind == "ticket.updated" || @.kind == "ticket.moved" ||
      @.kind == "ticket.deleted" || @.kind == "ticket.fields_changed" || @.kind == "ticket.any" ||
      @.kind == "approval.completed" || @.kind == "approval.rejected"
    )') THEN 'enabled'
    ELSE 'disabled'
  END
)::pipeline_state_next;
--> statement-breakpoint
DROP TYPE pipeline_state;
--> statement-breakpoint
ALTER TYPE pipeline_state_next RENAME TO pipeline_state;
--> statement-breakpoint
ALTER TABLE pipelines ALTER COLUMN state SET DEFAULT 'disabled';
--> statement-breakpoint
ALTER TABLE pipeline_runs ADD COLUMN remove_action_revision uuid;
