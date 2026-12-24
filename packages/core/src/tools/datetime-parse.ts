import type { ToolDefinition } from "./types.js";

export const datetimeParseTool = {
  kind: "datetime.parse",
  name: "parse_datetime",
  group: "datetime",
  icon: "calendarSearch",
  label: "Parse date & time",
  hint: "Parses an ISO date, date string or Unix timestamp into structured date/time parts.",
  description:
    "Parse a date/time value into a normalized instant and calendar parts. Accepts ISO 8601 strings, "
    + "date-only strings, local date-times (interpreted in the chosen timezone), RFC-style dates and Unix "
    + "timestamps in seconds or milliseconds. Returns iso, timezone, date, time, weekday, offset, "
    + "unixSeconds, unixMilliseconds and parts.",
  parameters: {
    type: "object",
    properties: {
      value: {
        type: "string",
        description: "Date/time string to parse, or a Unix timestamp (seconds or milliseconds) as text or number.",
      },
      timezone: {
        type: "string",
        description: "Optional IANA timezone used for inputs without an explicit offset and for returned parts.",
      },
    },
    required: ["value"],
  },
  settings: [
    {
      key: "timezone", label: "Default timezone", type: "string", defaultValue: "UTC",
      placeholder: "UTC or IANA zone, e.g. Europe/Berlin", maxLength: 100,
      description: "Timezone used when the model does not pass one and the input has no explicit offset.",
    },
  ],
  service: "datetime",
} satisfies ToolDefinition;
