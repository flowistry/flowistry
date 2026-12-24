ALTER TABLE "pipelines" ADD COLUMN "tool_presets" jsonb DEFAULT '[]'::jsonb NOT NULL;
