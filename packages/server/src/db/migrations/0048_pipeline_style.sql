ALTER TABLE pipelines ADD COLUMN icon text DEFAULT 'zap' NOT NULL;
--> statement-breakpoint
ALTER TABLE pipelines ADD COLUMN color text DEFAULT 'indigo' NOT NULL;
