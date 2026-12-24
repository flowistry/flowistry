CREATE TABLE "agent_pools" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"enrollment_token_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_managers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pool_id" uuid NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"version" text,
	"status" text DEFAULT 'offline' NOT NULL,
	"draining" boolean DEFAULT false NOT NULL,
	"last_seen_at" timestamp with time zone,
	"max_runners" integer DEFAULT 1 NOT NULL,
	"min_idle_runners" integer DEFAULT 0 NOT NULL,
	"ready_runners" integer DEFAULT 0 NOT NULL,
	"busy_runners" integer DEFAULT 0 NOT NULL,
	"starting_runners" integer DEFAULT 0 NOT NULL,
	"capabilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"runner_image" text,
	"runner_image_digest" text,
	"optional_profiles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"resources" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "run_artifacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"checksum" text,
	"data" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_managers" ADD CONSTRAINT "agent_managers_pool_id_agent_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "public"."agent_pools"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "run_artifacts" ADD CONSTRAINT "run_artifacts_run_id_pipeline_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."pipeline_runs"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "run_artifacts" ADD CONSTRAINT "run_artifacts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "agent_pools_name_key" ON "agent_pools" USING btree ("name");
--> statement-breakpoint
CREATE UNIQUE INDEX "agent_managers_pool_name_key" ON "agent_managers" USING btree ("pool_id","name");
--> statement-breakpoint
CREATE UNIQUE INDEX "agent_managers_token_hash_key" ON "agent_managers" USING btree ("token_hash");
--> statement-breakpoint
CREATE INDEX "run_artifacts_run_idx" ON "run_artifacts" USING btree ("run_id");
--> statement-breakpoint
CREATE INDEX "run_artifacts_project_idx" ON "run_artifacts" USING btree ("project_id");
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "agent_pool_id" uuid;
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_agent_pool_id_agent_pools_id_fk" FOREIGN KEY ("agent_pool_id") REFERENCES "public"."agent_pools"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "projects_agent_pool_idx" ON "projects" USING btree ("agent_pool_id");
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "pool_id" uuid;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "claimed_by_manager_id" uuid;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "runner_id" text;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "runner_image_digest" text;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "lease_token" uuid;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "lease_expires_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "attempt" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "last_event_seq" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "cancel_requested_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "workspace" jsonb;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "runner_log" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD CONSTRAINT "pipeline_runs_pool_id_agent_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "public"."agent_pools"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD CONSTRAINT "pipeline_runs_claimed_by_manager_id_agent_managers_id_fk" FOREIGN KEY ("claimed_by_manager_id") REFERENCES "public"."agent_managers"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "pipeline_runs_pool_queue_idx" ON "pipeline_runs" USING btree ("pool_id","status","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "pipeline_runs_one_running_per_runner_idx" ON "pipeline_runs" USING btree ("runner_id") WHERE status = 'running' AND runner_id IS NOT NULL;
--> statement-breakpoint
INSERT INTO "agent_pools" ("name", "description") VALUES ('default', 'Default agent pool') ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
UPDATE "projects" SET "agent_pool_id" = (SELECT "id" FROM "agent_pools" WHERE "name" = 'default' LIMIT 1) WHERE "agent_pool_id" IS NULL;
