-- Keep version numbers immutable even when the newest or only file is deleted.
CREATE TABLE ticket_artifact_versions (
  ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  key text NOT NULL,
  version integer NOT NULL,
  PRIMARY KEY (ticket_id, key)
);
--> statement-breakpoint
INSERT INTO ticket_artifact_versions (ticket_id, key, version)
SELECT ticket_id, key, max(version) FROM ticket_artifacts GROUP BY ticket_id, key;
