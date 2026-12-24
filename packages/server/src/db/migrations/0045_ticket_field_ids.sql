-- Give every custom ticket field a stable id so renames, option migrations and audit entries
-- can identify it across settings saves.
UPDATE "ticket_field_settings"
SET "settings" = jsonb_set(
  "settings",
  '{fields}',
  COALESCE((
    SELECT jsonb_agg(
      CASE WHEN (entry.field ? 'id') AND NULLIF(entry.field->>'id', '') IS NOT NULL
        THEN entry.field
        ELSE entry.field || jsonb_build_object('id', gen_random_uuid())
      END
      ORDER BY entry.ordinality
    )
    FROM jsonb_array_elements(COALESCE("settings"->'fields', '[]'::jsonb)) WITH ORDINALITY AS entry(field, ordinality)
  ), '[]'::jsonb)
)
WHERE jsonb_typeof("settings"->'fields') = 'array'
  AND jsonb_array_length("settings"->'fields') > 0;
