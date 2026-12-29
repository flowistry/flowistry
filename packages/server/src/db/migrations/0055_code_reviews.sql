ALTER TABLE repository_branches ADD COLUMN require_review boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE TABLE ticket_branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  repository_id uuid NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  target text NOT NULL,
  base text NOT NULL,
  head text NOT NULL,
  merged boolean NOT NULL DEFAULT false
);
--> statement-breakpoint
CREATE UNIQUE INDEX ticket_branch_active ON ticket_branches(ticket_id, repository_id, target) WHERE NOT merged;
--> statement-breakpoint
CREATE TABLE code_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number serial NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES ticket_branches(id) ON DELETE CASCADE,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX review_active ON code_reviews(branch_id) WHERE status NOT IN ('closed','merged');
--> statement-breakpoint
CREATE TABLE review_revisions (
  review_id uuid NOT NULL REFERENCES code_reviews(id) ON DELETE CASCADE,
  number integer NOT NULL,
  base text NOT NULL,
  head text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  checks jsonb NOT NULL,
  entries jsonb NOT NULL DEFAULT '[]',
  summary text NOT NULL DEFAULT '',
  PRIMARY KEY(review_id, number)
);
