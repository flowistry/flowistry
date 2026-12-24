-- Ticket types become per-project data, exactly like board columns.
CREATE TABLE "ticket_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer NOT NULL,
	"icon" text DEFAULT 'circle-dot' NOT NULL,
	"color" text DEFAULT 'slate' NOT NULL,
	CONSTRAINT "ticket_types_name_idx" UNIQUE("project_id","name")
);
--> statement-breakpoint
ALTER TABLE "ticket_types" ADD CONSTRAINT "ticket_types_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "ticket_types_order_idx" ON "ticket_types" USING btree ("project_id","sort_order");
--> statement-breakpoint
-- Existing projects inherit the four kinds tickets used to be limited to.
INSERT INTO "ticket_types" ("project_id", "name", "icon", "color", "sort_order")
SELECT p.id, d.name, d.icon, d.color, d.ord - 1
FROM "projects" p
CROSS JOIN (VALUES
	('Task', 'clipboard-check', 'slate', 1),
	('Bug', 'bug', 'red', 2),
	('Feature', 'sparkles', 'indigo', 3),
	('Chore', 'package', 'teal', 4)
) AS d(name, icon, color, ord)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "type_id" uuid;
--> statement-breakpoint
-- Point each ticket at its project's row of the same name.
UPDATE "tickets" t SET "type_id" = ty.id FROM "ticket_types" ty
WHERE ty.project_id = t.project_id AND lower(ty.name) = lower(t.type);
--> statement-breakpoint
UPDATE "tickets" t SET "type_id" = (
	SELECT ty.id FROM "ticket_types" ty WHERE ty.project_id = t.project_id ORDER BY ty.sort_order LIMIT 1)
WHERE t."type_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "tickets" ALTER COLUMN "type_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "tickets" DROP COLUMN "type";
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_type_id_ticket_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."ticket_types"("id") ON DELETE restrict ON UPDATE no action;
