import type { ToolDefinition } from "./types.js";

export const datetimeAddTool = {
  kind: "datetime.add",
  name: "add_to_datetime",
  group: "datetime",
  icon: "calendarPlus",
  label: "Add to date & time",
  hint: "Adds or subtracts years, months, weeks, days, hours, minutes, seconds or milliseconds.",
  description:
    "Add a duration to a date/time value. Negative amounts subtract. Calendar units (years, quarters, "
    + "months, weeks, days) preserve the local wall-clock time in the chosen timezone; time units "
    + "(hours, minutes, seconds, milliseconds) add exact elapsed time. Returns the original and resulting "
    + "iso, result, formatted, timezone, date, time, weekday, offset and unixMilliseconds.",
  parameters: {
    type: "object",
    properties: {
      value: { type: "string", description: "Starting date/time string or Unix timestamp." },
      amount: { type: "number", description: "Numeric amount to add; use a negative number to subtract." },
      unit: {
        type: "string",
        enum: [
          "years", "quarters", "months", "weeks", "days", "hours", "minutes", "seconds", "milliseconds",
          "year", "quarter", "month", "week", "day", "hour", "minute", "second", "millisecond",
        ],
        description: "Unit of the amount.",
      },
      timezone: {
        type: "string",
        description: "Optional IANA timezone for calendar arithmetic and returned parts.",
      },
    },
    required: ["value", "amount", "unit"],
  },
  settings: [
    {
      key: "timezone", label: "Default timezone", type: "string", defaultValue: "UTC",
      placeholder: "UTC or IANA zone, e.g. Europe/Berlin", maxLength: 100,
      description: "Timezone used when the model does not pass one.",
    },
  ],
  service: "datetime",
} satisfies ToolDefinition;
