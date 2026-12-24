CREATE TABLE "boards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "boards" ADD CONSTRAINT "boards_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "boards_project_name_key" ON "boards" USING btree ("project_id","name");--> statement-breakpoint
CREATE INDEX "boards_project_idx" ON "boards" USING btree ("project_id");--> statement-breakpoint
-- Every existing project gets one default board that receives its current vocabulary and tickets.
INSERT INTO "boards" ("project_id", "name") SELECT "id", 'Board' FROM "projects";--> statement-breakpoint
ALTER TABLE "ticket_statuses" ADD COLUMN "board_id" uuid;--> statement-breakpoint
UPDATE "ticket_statuses" s SET "board_id" = b."id" FROM "boards" b WHERE b."project_id" = s."project_id";--> statement-breakpoint
ALTER TABLE "ticket_statuses" ALTER COLUMN "board_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_statuses" ADD CONSTRAINT "ticket_statuses_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_statuses" DROP CONSTRAINT IF EXISTS "ticket_statuses_name_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "ticket_statuses_name_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "ticket_statuses_board_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_statuses_board_name_idx" ON "ticket_statuses" USING btree ("board_id","name");--> statement-breakpoint
CREATE INDEX "ticket_statuses_board_idx" ON "ticket_statuses" USING btree ("board_id","sort_order");--> statement-breakpoint
ALTER TABLE "ticket_types" ADD COLUMN "board_id" uuid;--> statement-breakpoint
UPDATE "ticket_types" s SET "board_id" = b."id" FROM "boards" b WHERE b."project_id" = s."project_id";--> statement-breakpoint
ALTER TABLE "ticket_types" ALTER COLUMN "board_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_types" ADD CONSTRAINT "ticket_types_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_types" DROP CONSTRAINT IF EXISTS "ticket_types_name_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "ticket_types_name_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "ticket_types_order_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_types_board_name_idx" ON "ticket_types" USING btree ("board_id","name");--> statement-breakpoint
CREATE INDEX "ticket_types_order_idx" ON "ticket_types" USING btree ("board_id","sort_order");--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "board_id" uuid;--> statement-breakpoint
UPDATE "tickets" t SET "board_id" = b."id" FROM "boards" b WHERE b."project_id" = t."project_id";--> statement-breakpoint
ALTER TABLE "tickets" ALTER COLUMN "board_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
DROP INDEX IF EXISTS "tickets_board_idx";--> statement-breakpoint
CREATE INDEX "tickets_board_idx" ON "tickets" USING btree ("project_id","board_id","status_id","number");
