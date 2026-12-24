ALTER TABLE tickets ADD COLUMN fields jsonb NOT NULL DEFAULT '{}', ADD COLUMN field_revision integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE pipeline_runs ADD COLUMN parent_run_id uuid, ADD COLUMN ancestors jsonb NOT NULL DEFAULT '[]';
--> statement-breakpoint
CREATE INDEX pipeline_runs_parent_idx ON pipeline_runs(parent_run_id);
--> statement-breakpoint
CREATE TABLE ticket_field_settings (
  project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, settings jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE ticket_field_history (
  ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE, revision integer NOT NULL,
  before_values jsonb NOT NULL, after_values jsonb NOT NULL, author_id uuid NOT NULL, author_name text NOT NULL,
  pipeline_id uuid, run_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(ticket_id, revision)
);
--> statement-breakpoint
CREATE TABLE ticket_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  key text NOT NULL, version integer NOT NULL, name text NOT NULL, description text NOT NULL, metadata jsonb NOT NULL,
  content_type text NOT NULL, size integer NOT NULL, checksum text NOT NULL, data text NOT NULL,
  author_id uuid NOT NULL, author_name text NOT NULL, pipeline_id uuid, run_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(ticket_id, key, version)
);
