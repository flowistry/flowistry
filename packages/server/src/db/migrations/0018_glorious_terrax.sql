ALTER TABLE "pipeline_runs" ADD COLUMN "ticket_id" uuid;--> statement-breakpoint
UPDATE "pipeline_runs" r SET "ticket_id" = t.id FROM tickets t WHERE r."source_event" IS NOT NULL AND t.id::text = r."values" ->> 'ticketId';--> statement-breakpoint
CREATE INDEX "pipeline_runs_ticket_idx" ON "pipeline_runs" USING btree ("ticket_id","created_at");
