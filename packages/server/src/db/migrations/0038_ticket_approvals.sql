CREATE TABLE "ticket_approvals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "ticket_id" uuid NOT NULL REFERENCES "tickets"("id") ON DELETE CASCADE,
  "key" text NOT NULL,
  "title" text NOT NULL,
  "description" text NOT NULL,
  "revision" integer NOT NULL DEFAULT 1,
  "status" text NOT NULL DEFAULT 'pending',
  "source" jsonb NOT NULL,
  "items" jsonb NOT NULL,
  "cancelled_by" jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX "ticket_approvals_ticket_idx" ON "ticket_approvals" ("ticket_id", "created_at");
