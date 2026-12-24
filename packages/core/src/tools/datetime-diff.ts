import type { ToolDefinition } from "./types.js";

export const datetimeDiffTool = {
  kind: "datetime.diff",
  name: "datetime_difference",
  group: "datetime",
  icon: "hourglass",
  label: "Date & time difference",
  hint: "Computes the elapsed time between two dates in a chosen unit, with a day/time breakdown.",
  description:
    "Compute the difference to - from between two date/time values. Returns the signed difference in "
    + "milliseconds, seconds, minutes, hours, days, weeks, a requested unit and a normalized day/time "
    + "breakdown. Accepts ISO date/time strings, local date-times and Unix timestamps.",
  parameters: {
    type: "object",
    properties: {
      from: { type: "string", description: "Start date/time string or Unix timestamp." },
      to: { type: "string", description: "End date/time string or Unix timestamp." },
      unit: {
        type: "string",
        enum: ["milliseconds", "seconds", "minutes", "hours", "days", "weeks"],
        description: "Optional unit for the difference value. Defaults to milliseconds.",
      },
      timezone: {
        type: "string",
        description: "Optional IANA timezone used to parse local date-times without an offset.",
      },
    },
    required: ["from", "to"],
  },
  settings: [
    {
      key: "timezone", label: "Default timezone", type: "string", defaultValue: "UTC",
      placeholder: "UTC or IANA zone, e.g. Europe/Berlin", maxLength: 100,
      description: "Timezone used to parse inputs that have no explicit offset.",
    },
  ],
  service: "datetime",
} satisfies ToolDefinition;
