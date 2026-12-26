CREATE TABLE "model_http_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "run_id" uuid NOT NULL REFERENCES "pipeline_runs"("id") ON DELETE CASCADE,
  "node_id" text NOT NULL,
  "method" text NOT NULL,
  "url" text NOT NULL,
  "headers" jsonb NOT NULL,
  "body_bytes" integer NOT NULL,
  "chunks" text[] NOT NULL,
  "started_at" timestamptz NOT NULL,
  "status" integer,
  "duration_ms" integer,
  "error" text
);
--> statement-breakpoint
CREATE INDEX "model_http_requests_node_idx" ON "model_http_requests" ("run_id", "node_id", "started_at");
--> statement-breakpoint
CREATE TABLE "model_http_chunks" (
  "run_id" uuid NOT NULL REFERENCES "pipeline_runs"("id") ON DELETE CASCADE,
  "digest" text NOT NULL,
  "content" text NOT NULL,
  PRIMARY KEY ("run_id", "digest")
);
