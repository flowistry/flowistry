CREATE TABLE "pipeline_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"color" text DEFAULT 'indigo' NOT NULL,
	"icon" text DEFAULT '📁' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pipeline_folders" ADD CONSTRAINT "pipeline_folders_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "pipeline_folders" ADD CONSTRAINT "pipeline_folders_parent_id_pipeline_folders_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."pipeline_folders"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "pipeline_folders_project_idx" ON "pipeline_folders" USING btree ("project_id");
--> statement-breakpoint
CREATE INDEX "pipeline_folders_parent_idx" ON "pipeline_folders" USING btree ("parent_id");
--> statement-breakpoint
ALTER TABLE "pipelines" ADD COLUMN "folder_id" uuid;
--> statement-breakpoint
ALTER TABLE "pipelines" ADD COLUMN "favorite" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "pipelines" ADD CONSTRAINT "pipelines_folder_id_pipeline_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."pipeline_folders"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "pipelines_folder_idx" ON "pipelines" USING btree ("folder_id");
