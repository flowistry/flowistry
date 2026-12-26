ALTER TABLE "model_http_requests" ADD COLUMN "response_headers" jsonb;
--> statement-breakpoint
ALTER TABLE "model_http_requests" ADD COLUMN "response_chunks" text[];
--> statement-breakpoint
ALTER TABLE "model_http_requests" ADD COLUMN "response_bytes" integer;
