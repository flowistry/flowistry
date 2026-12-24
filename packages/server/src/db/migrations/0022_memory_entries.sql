CREATE TYPE "public"."memory_kind" AS ENUM('fact', 'process', 'done', 'conventions', 'architecture', 'decision', 'glossary', 'episode');--> statement-breakpoint
CREATE TYPE "public"."memory_status" AS ENUM('active', 'proposed', 'archived');--> statement-breakpoint
CREATE TYPE "public"."memory_source" AS ENUM('manual', 'ticket', 'run', 'sync');--> statement-breakpoint
CREATE TABLE "memory_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" "public"."memory_kind" NOT NULL,
	"key" text NOT NULL,
	"title" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"value" text,
	"sections" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source_type" "public"."memory_source" DEFAULT 'manual' NOT NULL,
	"status" "public"."memory_status" DEFAULT 'active' NOT NULL,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ttl_days" integer DEFAULT 90 NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "memory_entries" ADD CONSTRAINT "memory_entries_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "memory_entries_project_key_idx" ON "memory_entries" USING btree ("project_id","key");--> statement-breakpoint
CREATE INDEX "memory_entries_project_kind_idx" ON "memory_entries" USING btree ("project_id","kind");
