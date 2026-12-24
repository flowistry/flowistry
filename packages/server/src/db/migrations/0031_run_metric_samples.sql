CREATE TABLE "run_metric_samples" (
	"id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"memory_used_bytes" bigint NOT NULL,
	"memory_limit_bytes" bigint,
	"workspace_bytes" bigint,
	"disk_available_bytes" bigint,
	"disk_total_bytes" bigint
);
--> statement-breakpoint
ALTER TABLE "run_metric_samples" ADD CONSTRAINT "run_metric_samples_run_id_pipeline_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."pipeline_runs"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "run_metric_samples_run_at_idx" ON "run_metric_samples" USING btree ("run_id","at");
