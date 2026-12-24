ALTER TABLE "pipeline_runs" ADD COLUMN "current_node" text;--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN "finished_at" timestamp with time zone;