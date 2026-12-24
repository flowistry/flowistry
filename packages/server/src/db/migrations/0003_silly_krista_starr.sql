ALTER TABLE "pipeline_runs" ADD COLUMN "number" integer;--> statement-breakpoint
UPDATE "pipeline_runs" r SET number = s.n FROM (
  SELECT id, row_number() OVER (PARTITION BY pipeline_id ORDER BY created_at, id) AS n FROM "pipeline_runs"
) s WHERE s.id = r.id;--> statement-breakpoint
ALTER TABLE "pipeline_runs" ALTER COLUMN "number" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "pipeline_runs_number_idx" ON "pipeline_runs" USING btree ("pipeline_id","number");
