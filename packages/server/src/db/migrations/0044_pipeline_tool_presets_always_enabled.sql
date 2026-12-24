-- Tool presets are always available to Agents: normalize old rows with no icon or a legacy
-- per-preset enabled flag, and fill a fallback description when an old disabled preset had none.
UPDATE "pipelines"
SET "tool_presets" = COALESCE((
  SELECT jsonb_agg(
    (entry.preset - 'enabled')
    || jsonb_build_object(
      'icon', COALESCE(NULLIF(entry.preset->>'icon', ''), 'workflow'),
      'description', COALESCE(
        NULLIF(BTRIM(COALESCE(entry.preset->>'description', '')), ''),
        'Run the ' || "pipelines"."name" || ' pipeline.'
      )
    )
    ORDER BY entry.ordinality
  )
  FROM jsonb_array_elements("pipelines"."tool_presets") WITH ORDINALITY AS entry(preset, ordinality)
), '[]'::jsonb)
WHERE jsonb_typeof("tool_presets") = 'array'
  AND jsonb_array_length("tool_presets") > 0;
