-- Preserve existing locks as event-triggered runs switch to an explicit per-run flag.
UPDATE "pipeline_runs" SET "prevent_manual_changes" = true
WHERE "source_event" IS NOT NULL AND "status" IN ('queued', 'running');
