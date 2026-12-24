import {
  datetimeAddTool, datetimeDiffTool, datetimeFormatTool, datetimeNowTool, datetimeParseTool,
  resolveToolSettings,
} from "@flowistry/core";
import { optionalString, settingString, stringArg, type ToolContext } from "./types.js";

export interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
}

interface ZonedDescription {
  iso: string;
  timezone: string;
  date: string;
  time: string;
  weekday: string;
  offset: string;
  unixSeconds: number;
  unixMilliseconds: number;
  parts: DateParts;
}

const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

/** Validates and returns a canonical IANA timezone name (or "UTC" fallback). */
export function normalizeTimeZone(raw: string | undefined, fallback: string | undefined): string {
  const zone = (raw?.trim() || fallback?.trim() || "UTC");
  try {
    formatterFor(zone).format(new Date(0));
  } catch {
    throw new Error(`Unknown timezone “${zone}”. Use an IANA name such as UTC, Europe/Berlin or America/New_York.`);
  }
  return zone;
}

function pad(value: number, width = 2): string {
  return String(Math.abs(Math.trunc(value))).padStart(width, "0");
}

function utcDate(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return date;
}

function daysInMonth(year: number, month: number): number {
  return new Date(utcDate(year, month + 1, 0).getTime()).getUTCDate();
}

/** Wall-clock parts of an instant in a timezone. */
export function zonedParts(date: Date, timeZone: string): DateParts {
  const values: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(date)) {
    if (part.type === "year" || part.type === "month" || part.type === "day"
      || part.type === "hour" || part.type === "minute" || part.type === "second") {
      values[part.type] = Number(part.value);
    }
  }
  return {
    year: values.year ?? 1970,
    month: values.month ?? 1,
    day: values.day ?? 1,
    hour: (values.hour ?? 0) % 24,
    minute: values.minute ?? 0,
    second: values.second ?? 0,
    millisecond: date.getUTCMilliseconds(),
  };
}

function wallToUtcMs(parts: DateParts): number {
  const date = new Date(0);
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  date.setUTCHours(parts.hour, parts.minute, parts.second, parts.millisecond);
  return date.getTime();
}

/** Offset of a timezone at an instant, in milliseconds east of UTC. */
function timeZoneOffsetMs(date: Date, timeZone: string): number {
  return wallToUtcMs(zonedParts(date, timeZone)) - date.getTime();
}

/** Converts wall-clock parts in a timezone to the corresponding instant. */
function zonedWallToDate(parts: DateParts, timeZone: string): Date {
  const guess = wallToUtcMs(parts);
  const firstOffset = timeZoneOffsetMs(new Date(guess), timeZone);
  const first = guess - firstOffset;
  const secondOffset = timeZoneOffsetMs(new Date(first), timeZone);
  if (secondOffset === firstOffset) return new Date(first);
  return new Date(guess - secondOffset);
}

function formatOffset(offsetMs: number, style: "X" | "XX" | "XXX" | "Z"): string {
  const sign = offsetMs >= 0 ? "+" : "-";
  const totalMinutes = Math.round(Math.abs(offsetMs) / 60_000);
  const hours = pad(Math.floor(totalMinutes / 60));
  const minutes = pad(totalMinutes % 60);
  if (style === "X") return `${sign}${hours}`;
  if (style === "XX" || style === "Z") return `${sign}${hours}${minutes}`;
  return `${sign}${hours}:${minutes}`;
}

function validateWallParts(parts: DateParts, label: string): void {
  if (!Number.isInteger(parts.year) || parts.year < 1 || parts.year > 9999) {
    throw new Error(`${label} year must be between 0001 and 9999.`);
  }
  if (parts.month < 1 || parts.month > 12) throw new Error(`${label} month must be between 01 and 12.`);
  const maxDay = daysInMonth(parts.year, parts.month);
  if (parts.day < 1 || parts.day > maxDay) {
    throw new Error(`${label} day must be between 01 and ${pad(maxDay)} for ${parts.year}-${pad(parts.month)}.`);
  }
  if (parts.hour < 0 || parts.hour > 23) throw new Error(`${label} hour must be between 00 and 23.`);
  if (parts.minute < 0 || parts.minute > 59) throw new Error(`${label} minute must be between 00 and 59.`);
  if (parts.second < 0 || parts.second > 59) throw new Error(`${label} second must be between 00 and 59.`);
}

function timestampToMs(value: number): number {
  if (!Number.isFinite(value)) throw new Error("The timestamp must be a finite number.");
  // Seconds are ~1e9 today; anything smaller than ~1e11 is treated as seconds.
  return Math.abs(value) < 1e11 ? Math.round(value * 1000) : Math.round(value);
}

/** Parses a date/time value into an instant; naive inputs are interpreted in `timeZone`. */
export function parseDateInput(value: unknown, timeZone: string, field = "value"): Date {
  if (typeof value === "number") return new Date(timestampToMs(value));
  if (typeof value !== "string") {
    throw new Error(`“${field}” must be a date/time string or Unix timestamp.`);
  }
  const text = value.trim();
  if (text === "") throw new Error(`“${field}” must not be empty.`);
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return new Date(timestampToMs(Number(text)));

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (dateOnly !== null) {
    const parts: DateParts = {
      year: Number(dateOnly[1]), month: Number(dateOnly[2]), day: Number(dateOnly[3]),
      hour: 0, minute: 0, second: 0, millisecond: 0,
    };
    validateWallParts(parts, `“${field}”`);
    return zonedWallToDate(parts, timeZone);
  }
  const local = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/.exec(text);
  if (local !== null) {
    const fraction = local[7] ?? "";
    const parts: DateParts = {
      year: Number(local[1]), month: Number(local[2]), day: Number(local[3]),
      hour: Number(local[4]), minute: Number(local[5]), second: Number(local[6] ?? 0),
      millisecond: fraction === "" ? 0 : Number(fraction.padEnd(3, "0").slice(0, 3)),
    };
    validateWallParts(parts, `“${field}”`);
    return zonedWallToDate(parts, timeZone);
  }
  const parsed = Date.parse(text);
  if (Number.isNaN(parsed)) {
    throw new Error(`Could not parse “${field}” as a date/time: “${text}”. Use ISO 8601, e.g. 2026-12-17T12:30:00Z.`);
  }
  return new Date(parsed);
}

function weekdayOf(parts: DateParts): number {
  return utcDate(parts.year, parts.month, parts.day).getUTCDay();
}

/** Formats an instant in a timezone. Pattern tokens: yyyy yy MMMM MMM MM M dd d EEEE EEE HH H hh h mm m ss s SSS a XXX XX X Z. */
export function formatDateInTimeZone(date: Date, timeZone: string, rawFormat: string | undefined): string {
  const format = (rawFormat?.trim() || "yyyy-MM-dd HH:mm:ss");
  const lower = format.toLowerCase();
  if (lower === "iso" || lower === "rfc3339") return date.toISOString();
  const pattern = lower === "date" ? "yyyy-MM-dd"
    : lower === "time" ? "HH:mm:ss"
      : lower === "datetime" ? "yyyy-MM-dd HH:mm:ss"
        : format;
  const parts = zonedParts(date, timeZone);
  const weekday = weekdayOf(parts);
  const offsetMs = timeZoneOffsetMs(date, timeZone);
  const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  const tokenPattern = /yyyy|yy|MMMM|MMM|MM|M|dd|d|EEEE|EEE|HH|H|hh|h|mm|m|ss|s|SSS|a|XXX|XX|X|Z|'[^']*'|[\s\S]/g;
  return pattern.replace(tokenPattern, (token) => {
    switch (token) {
      case "yyyy": return pad(parts.year, 4);
      case "yy": return pad(parts.year % 100);
      case "MMMM": return MONTHS_LONG[parts.month - 1]!;
      case "MMM": return MONTHS_SHORT[parts.month - 1]!;
      case "MM": return pad(parts.month);
      case "M": return String(parts.month);
      case "dd": return pad(parts.day);
      case "d": return String(parts.day);
      case "EEEE": return WEEKDAYS_LONG[weekday]!;
      case "EEE": return WEEKDAYS_SHORT[weekday]!;
      case "HH": return pad(parts.hour);
      case "H": return String(parts.hour);
      case "hh": return pad(hour12);
      case "h": return String(hour12);
      case "mm": return pad(parts.minute);
      case "m": return String(parts.minute);
      case "ss": return pad(parts.second);
      case "s": return String(parts.second);
      case "SSS": return pad(parts.millisecond, 3);
      case "a": return parts.hour < 12 ? "AM" : "PM";
      case "XXX": return formatOffset(offsetMs, "XXX");
      case "XX": return formatOffset(offsetMs, "XX");
      case "X": return formatOffset(offsetMs, "X");
      case "Z": return formatOffset(offsetMs, "Z");
      default:
        if (token.startsWith("'") && token.endsWith("'") && token.length >= 2) return token.slice(1, -1);
        return token;
    }
  });
}

function describeDate(date: Date, timeZone: string): ZonedDescription {
  const parts = zonedParts(date, timeZone);
  const offsetMs = timeZoneOffsetMs(date, timeZone);
  return {
    iso: date.toISOString(),
    timezone: timeZone,
    date: `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)}`,
    time: `${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}`,
    weekday: WEEKDAYS_LONG[weekdayOf(parts)]!,
    offset: formatOffset(offsetMs, "XXX"),
    unixSeconds: Math.floor(date.getTime() / 1000),
    unixMilliseconds: date.getTime(),
    parts,
  };
}

type DurationUnit = "years" | "quarters" | "months" | "weeks" | "days" | "hours" | "minutes" | "seconds" | "milliseconds";

const UNIT_ALIASES: Record<string, DurationUnit> = {
  year: "years", years: "years", quarter: "quarters", quarters: "quarters",
  month: "months", months: "months", week: "weeks", weeks: "weeks",
  day: "days", days: "days", hour: "hours", hours: "hours",
  minute: "minutes", minutes: "minutes", second: "seconds", seconds: "seconds",
  millisecond: "milliseconds", milliseconds: "milliseconds",
};

function requiredNumber(args: Record<string, unknown>, name: string, tool: string): number {
  const value = args[name];
  if (value === undefined || value === null || value === "") {
    throw new Error(`${tool}: “${name}” is required.`);
  }
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${tool}: “${name}” must be a finite number.`);
  return parsed;
}

function normalizeUnit(raw: string): DurationUnit {
  const unit = UNIT_ALIASES[raw.trim().toLowerCase()];
  if (unit === undefined) {
    throw new Error(`Unknown unit “${raw}”. Use years, quarters, months, weeks, days, hours, minutes, seconds or milliseconds.`);
  }
  return unit;
}

function addToDate(date: Date, amount: number, unit: DurationUnit, timeZone: string): Date {
  const fixedMs: Partial<Record<DurationUnit, number>> = {
    hours: 3_600_000, minutes: 60_000, seconds: 1_000, milliseconds: 1,
  };
  const fixed = fixedMs[unit];
  if (fixed !== undefined) return new Date(date.getTime() + amount * fixed);
  if (!Number.isInteger(amount)) {
    throw new Error(`“amount” must be a whole number for calendar units (${unit}).`);
  }
  const parts = zonedParts(date, timeZone);
  if (unit === "years" || unit === "quarters" || unit === "months") {
    const deltaMonths = unit === "years" ? amount * 12 : unit === "quarters" ? amount * 3 : amount;
    const totalMonths = parts.year * 12 + (parts.month - 1) + deltaMonths;
    const year = Math.floor(totalMonths / 12);
    const month = totalMonths - year * 12 + 1;
    const day = Math.min(parts.day, daysInMonth(year, month));
    return zonedWallToDate({ ...parts, year, month, day }, timeZone);
  }
  const deltaDays = unit === "weeks" ? amount * 7 : amount;
  const shifted = utcDate(parts.year, parts.month, parts.day + deltaDays);
  return zonedWallToDate({
    ...parts,
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  }, timeZone);
}

/** Returns the frozen run clock as an instant; falls back to wall time when absent. */
function runNow(clock: ToolContext["clock"]): Date {
  if (clock?.now !== undefined) {
    const parsed = Date.parse(clock.now);
    if (!Number.isNaN(parsed)) return new Date(parsed);
  }
  return new Date();
}

function configuredZone(config: ToolContext["config"]): string {
  return normalizeTimeZone(undefined, settingString(config, "timezone") || "UTC");
}

export function datetimeNow({ arguments: args, config, clock }: ToolContext) {
  const cfg = resolveToolSettings(datetimeNowTool, config);
  const timezone = normalizeTimeZone(optionalString(args, "timezone"), settingString(cfg, "timezone") || "UTC");
  const format = optionalString(args, "format") ?? (settingString(cfg, "format") || "yyyy-MM-dd HH:mm:ss");
  const date = runNow(clock);
  const description = describeDate(date, timezone);
  return { ...description, formatted: formatDateInTimeZone(date, timezone, format) };
}

export function datetimeParse({ arguments: args, config }: ToolContext) {
  const cfg = resolveToolSettings(datetimeParseTool, config);
  const timezone = normalizeTimeZone(
    optionalString(args, "timezone"),
    settingString(cfg, "timezone") || configuredZone(config),
  );
  const value = args.value;
  if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
    throw new Error("parse_datetime: “value” is required.");
  }
  const date = parseDateInput(value, timezone, "value");
  return { ...describeDate(date, timezone), formatted: formatDateInTimeZone(date, timezone, "yyyy-MM-dd HH:mm:ss") };
}

export function datetimeFormat({ arguments: args, config }: ToolContext) {
  const cfg = resolveToolSettings(datetimeFormatTool, config);
  const timezone = normalizeTimeZone(optionalString(args, "timezone"), settingString(cfg, "timezone") || "UTC");
  const value = args.value;
  if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
    throw new Error("format_datetime: “value” is required.");
  }
  const date = parseDateInput(value, timezone, "value");
  const format = optionalString(args, "format") ?? (settingString(cfg, "format") || "yyyy-MM-dd HH:mm:ss");
  const description = describeDate(date, timezone);
  return {
    ...description,
    format,
    result: formatDateInTimeZone(date, timezone, format),
  };
}

export function datetimeAdd({ arguments: args, config }: ToolContext) {
  const cfg = resolveToolSettings(datetimeAddTool, config);
  const timezone = normalizeTimeZone(optionalString(args, "timezone"), settingString(cfg, "timezone") || "UTC");
  const value = args.value;
  if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
    throw new Error("add_to_datetime: “value” is required.");
  }
  const date = parseDateInput(value, timezone, "value");
  const amount = requiredNumber(args, "amount", "add_to_datetime");
  const unit = normalizeUnit(stringArg(args, "unit", "add_to_datetime"));
  const result = addToDate(date, amount, unit, timezone);
  const description = describeDate(result, timezone);
  return {
    from: date.toISOString(),
    amount,
    unit,
    ...description,
    iso: result.toISOString(),
    result: result.toISOString(),
    formatted: formatDateInTimeZone(result, timezone, "yyyy-MM-dd HH:mm:ss"),
  };
}

const DIFF_UNITS: Record<string, { unit: string; factor: number }> = {
  millisecond: { unit: "milliseconds", factor: 1 },
  milliseconds: { unit: "milliseconds", factor: 1 },
  second: { unit: "seconds", factor: 1_000 },
  seconds: { unit: "seconds", factor: 1_000 },
  minute: { unit: "minutes", factor: 60_000 },
  minutes: { unit: "minutes", factor: 60_000 },
  hour: { unit: "hours", factor: 3_600_000 },
  hours: { unit: "hours", factor: 3_600_000 },
  day: { unit: "days", factor: 86_400_000 },
  days: { unit: "days", factor: 86_400_000 },
  week: { unit: "weeks", factor: 604_800_000 },
  weeks: { unit: "weeks", factor: 604_800_000 },
};

export function datetimeDiff({ arguments: args, config }: ToolContext) {
  const cfg = resolveToolSettings(datetimeDiffTool, config);
  const timezone = normalizeTimeZone(optionalString(args, "timezone"), settingString(cfg, "timezone") || "UTC");
  for (const field of ["from", "to"] as const) {
    const value = args[field];
    if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
      throw new Error(`datetime_difference: “${field}” is required.`);
    }
  }
  const from = parseDateInput(args.from, timezone, "from");
  const to = parseDateInput(args.to, timezone, "to");
  const requested = optionalString(args, "unit")?.toLowerCase() ?? "milliseconds";
  const unitInfo = DIFF_UNITS[requested];
  if (unitInfo === undefined) {
    throw new Error(`Unknown unit “${requested}”. Use milliseconds, seconds, minutes, hours, days or weeks.`);
  }
  const ms = to.getTime() - from.getTime();
  const abs = Math.abs(ms);
  const days = Math.floor(abs / 86_400_000);
  let remainder = abs % 86_400_000;
  const hours = Math.floor(remainder / 3_600_000);
  remainder %= 3_600_000;
  const minutes = Math.floor(remainder / 60_000);
  remainder %= 60_000;
  const seconds = Math.floor(remainder / 1_000);
  const milliseconds = remainder % 1_000;
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    timezone,
    unit: unitInfo.unit,
    difference: ms / unitInfo.factor,
    milliseconds: ms,
    seconds: ms / 1_000,
    minutes: ms / 60_000,
    hours: ms / 3_600_000,
    days: ms / 86_400_000,
    weeks: ms / 604_800_000,
    breakdown: {
      negative: ms < 0,
      days,
      hours,
      minutes,
      seconds,
      milliseconds,
    },
  };
}
