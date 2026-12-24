CREATE TABLE "secrets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"project_id" uuid,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"kind" text DEFAULT 'other' NOT NULL,
	"current_version" integer DEFAULT 1 NOT NULL,
	"value_hint" text,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rotated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "secret_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"secret_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"value_ciphertext" text NOT NULL,
	"value_iv" text NOT NULL,
	"value_tag" text NOT NULL,
	"wrapped_dek" text NOT NULL,
	"wrapped_dek_iv" text NOT NULL,
	"wrapped_dek_tag" text NOT NULL,
	"kek_id" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "secrets" ADD CONSTRAINT "secrets_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "secrets" ADD CONSTRAINT "secrets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "secret_versions" ADD CONSTRAINT "secret_versions_secret_id_secrets_id_fk" FOREIGN KEY ("secret_id") REFERENCES "public"."secrets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "secret_versions_secret_version_key" ON "secret_versions" USING btree ("secret_id","version");--> statement-breakpoint
CREATE INDEX "secret_versions_secret_idx" ON "secret_versions" USING btree ("secret_id");--> statement-breakpoint
CREATE UNIQUE INDEX "secrets_org_name_key" ON "secrets" USING btree ("org_id","name") WHERE "secrets"."project_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "secrets_project_name_key" ON "secrets" USING btree ("project_id","name") WHERE "secrets"."project_id" is not null;--> statement-breakpoint
CREATE INDEX "secrets_org_idx" ON "secrets" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "secrets_project_idx" ON "secrets" USING btree ("project_id");--> statement-breakpoint
-- Existing built-in roles gain the new secret permissions without discarding custom edits.
UPDATE "roles" SET "permissions" = array_append("permissions", 'secret:read')
WHERE "is_system" AND "slug" IN ('operator', 'viewer')
  AND NOT ('*' = ANY("permissions")) AND NOT ('secret:*' = ANY("permissions")) AND NOT ('secret:read' = ANY("permissions"));--> statement-breakpoint
UPDATE "roles" SET "permissions" = array_append("permissions", 'secret:write')
WHERE "is_system" AND "slug" = 'operator'
  AND NOT ('*' = ANY("permissions")) AND NOT ('secret:*' = ANY("permissions")) AND NOT ('secret:write' = ANY("permissions"));
