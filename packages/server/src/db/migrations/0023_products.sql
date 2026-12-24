CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "products_org_slug_key" ON "products" USING btree ("org_id","slug");--> statement-breakpoint
CREATE INDEX "products_org_idx" ON "products" USING btree ("org_id");--> statement-breakpoint
-- Every organization gets one product to hold its existing projects; it can be renamed later.
INSERT INTO "products" ("org_id", "slug", "name", "description")
SELECT "id", 'general', 'General', 'Default product created during migration. Rename it and move projects as you like.'
FROM "organizations";--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "product_id" uuid;--> statement-breakpoint
UPDATE "projects" SET "product_id" = "products"."id"
FROM "products" WHERE "products"."org_id" = "projects"."org_id";--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "product_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
DROP INDEX IF EXISTS "projects_org_slug_key";--> statement-breakpoint
CREATE UNIQUE INDEX "projects_product_slug_key" ON "projects" USING btree ("product_id","slug");
