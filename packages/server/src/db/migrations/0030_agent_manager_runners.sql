ALTER TABLE "agent_managers" ADD COLUMN "runners" jsonb DEFAULT '[]'::jsonb NOT NULL;
