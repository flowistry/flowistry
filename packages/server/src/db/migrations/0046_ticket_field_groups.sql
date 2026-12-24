-- Promote ticket field groups to first-class entities with stable ids, description and visual metadata.
UPDATE "ticket_field_settings"
SET "settings" = jsonb_set(
  "settings",
  '{groups}',
  COALESCE((
    SELECT jsonb_agg(
      CASE WHEN (entry.grp ? 'id') AND NULLIF(entry.grp->>'id', '') IS NOT NULL
        THEN entry.grp
        ELSE entry.grp || jsonb_build_object('id', gen_random_uuid())
      END || jsonb_build_object(
        'description', COALESCE(entry.grp->>'description', ''),
        'icon', COALESCE(NULLIF(entry.grp->>'icon', ''), 'clipboard-check'),
        'color', COALESCE(NULLIF(entry.grp->>'color', ''), 'slate')
      )
      ORDER BY entry.ordinality
    )
    FROM jsonb_array_elements(COALESCE("settings"->'groups', '[]'::jsonb)) WITH ORDINALITY AS entry(grp, ordinality)
  ), '[]'::jsonb)
)
WHERE jsonb_typeof("settings"->'groups') = 'array';
