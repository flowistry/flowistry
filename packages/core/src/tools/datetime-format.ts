import type { ToolDefinition } from "./types.js";

export const datetimeFormatTool = {
  kind: "datetime.format",
  name: "format_datetime",
  group: "datetime",
  icon: "calendarDays",
  label: "Format date & time",
  hint: "Formats a date/time value in a chosen timezone with pattern tokens or a preset.",
  description:
    "Format a date/time value in a chosen IANA timezone. Accepts a format pattern using yyyy, yy, MMMM, MMM, "
    + "MM, M, dd, d, EEEE, EEE, HH, H, hh, h, mm, m, ss, s, SSS, a, XXX, XX, X and Z tokens, or a preset: "
    + "iso, date, time, datetime, rfc3339. Returns iso, timezone, format, result, date, time, weekday, "
    + "offset and unixMilliseconds.",
  parameters: {
    type: "object",
    properties: {
      value: {
        type: "string",
        description: "Date/time string to format, or a Unix timestamp (seconds or milliseconds).",
      },
      format: {
        type: "string",
        description: "Pattern or preset (iso, date, time, datetime, rfc3339). Defaults to yyyy-MM-dd HH:mm:ss.",
      },
      timezone: {
        type: "string",
        description: "Optional IANA timezone, e.g. UTC, Europe/Berlin, America/New_York.",
      },
    },
    required: ["value"],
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
      description: "Format pattern when the model does not pass one.",
    },
  ],
  service: "datetime",
} satisfies ToolDefinition;
