UPDATE "ticket_statuses" SET "color" = CASE "category"
  WHEN 'in_progress' THEN 'indigo'
  WHEN 'done' THEN 'green'
  WHEN 'cancelled' THEN 'red'
  ELSE 'slate' END WHERE "color" = 'auto';
--> statement-breakpoint
ALTER TABLE "ticket_statuses" ALTER COLUMN "color" SET DEFAULT 'slate';--> statement-breakpoint
ALTER TABLE "ticket_statuses" DROP COLUMN "category";