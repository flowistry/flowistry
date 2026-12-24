ALTER TABLE "ticket_statuses" ADD COLUMN "icon" text DEFAULT 'circle-dashed' NOT NULL;
--> statement-breakpoint
UPDATE "ticket_statuses" SET "icon" = CASE "category"
  WHEN 'in_progress' THEN 'circle-play'
  WHEN 'done' THEN 'circle-check'
  WHEN 'cancelled' THEN 'circle-x'
  ELSE 'circle-dashed' END;