ALTER TABLE "pipelines" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE INDEX "pipelines_order_idx" ON "pipelines" USING btree ("project_id","folder_id","sort_order");
