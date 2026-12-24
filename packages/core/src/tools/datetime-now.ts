import type { ToolDefinition } from "./types.js";

export const datetimeNowTool = {
  kind: "datetime.now",
  name: "get_current_datetime",
  group: "datetime",
  icon: "calendarClock",
  label: "Current date & time",
  hint: "Returns the run's current date and time in UTC or a chosen IANA timezone.",
  description:
    "Get the current date and time for this run (the clock is frozen at run start so reruns match). "
    + "Optionally pass an IANA timezone such as Europe/Berlin and a format pattern such as yyyy-MM-dd HH:mm:ss. "
    + "Returns iso, timezone, formatted, date, time, weekday, offset, unixSeconds, unixMilliseconds and parts.",
  parameters: {
    type: "object",
    properties: {
      timezone: {
        type: "string",
        description: "Optional IANA timezone, e.g. UTC, Europe/Berlin, America/New_York. Defaults to the tool setting (UTC).",
      },
      format: {
        type: "string",
        description: "Optional output format pattern or preset (iso, date, time, datetime, rfc3339). Defaults to yyyy-MM-dd HH:mm:ss.",
      },
    },
  },
  settings: [
    {
      key: "timezone", label: "Default timezone", type: "string", defaultValue: "UTC",
      placeholder: "UTC or IANA zone, e.g. Europe/Berlin", maxLength: 100,
      description: "Timezone used when the model does not pass one.",
    },
    {
      key: "format", label: "Default format", type: "string", defaultValue: "yyyy-MM-dd HH:mm:ss",
      placeholder: "yyyy-MM-dd HH:mm:ss", maxLength: 200,
      description: "Format pattern when the model does not pass one. Presets: iso, date, time, datetime, rfc3339.",
    },
  ],
  service: "datetime",
} satisfies ToolDefinition;
