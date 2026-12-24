CREATE TYPE "public"."pipeline_state" AS ENUM('manual', 'inactive', 'active');--> statement-breakpoint
ALTER TABLE "pipelines" ADD COLUMN "state" "pipeline_state" DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "pipelines" ADD COLUMN "trigger_event" text;--> statement-breakpoint
ALTER TABLE "pipelines" ADD COLUMN "automated_by" uuid;