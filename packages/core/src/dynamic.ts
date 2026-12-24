import { z } from "zod";

/**
 * Dynamic text: a node field that is either literal text or a template whose `{{ … }}` slots hold
 * a JavaScript expression over the values wired into that node. Parsing and the rules live here so
 * the editor, the server's save-time check and the worker agree; only *evaluation* is injected —
 * the worker runs a sandbox, a browser would use its own.
 *
 * Two rules keep this a template language rather than a programming environment:
 * **expressions compute, nodes act** (no fetch, no timers, no I/O in a slot), and every `$name` a
 * template reads becomes an input port on the node, so the wiring on the canvas still says where
 * the text comes from.
 */

/** A node text field: a bare string is literal; `{ dynamic: true }` interpolates `{{ … }}`. */
export const dynamicTextSchema = z.union([
  z.string().max(8000),
  z.object({ text: z.string().max(8000), dynamic: z.literal(true) }),
]);
export type DynamicText = z.infer<typeof dynamicTextSchema>;

/** Evaluates one expression against a scope of text values; throws on a syntax or runtime error. */
export type ExpressionEvaluator = (code: string, scope: Record<string, string>) => unknown;

/** Names a template gets for free, so they never turn into ports. */
export const BUILTIN_TEMPLATE_VARIABLES = ["json", "now", "today"] as const;

/** A `$name` reference. Names are port names everywhere else, so they follow the same shape. */
const REFERENCE = /\$([A-Za-z][A-Za-z0-9_-]{0,63})/g;

export function fieldText(field: DynamicText | undefined): string {
  return field === undefined ? "" : typeof field === "string" ? field : field.text;
}

export function isTemplate(field: DynamicText | undefined): boolean {
  return typeof field === "object" && field !== null && field.dynamic === true;
}

/** The stored form of an edited field: nothing for empty, an object only when it interpolates. */
export function dynamicField(text: string, dynamic: boolean): DynamicText | undefined {
  if (text === "") return undefined;
  return dynamic ? { text, dynamic: true } : text;
}

/** One piece of a parsed template. */
export type TemplatePart = { kind: "text"; value: string } | { kind: "code"; value: string };

/**
 * Splits a template into literal text and `{{ … }}` slots. A `{{` with no closing `}}` is kept as
 * literal text, so rendering never fails on a half-typed field; `checkTemplate` is what refuses it.
 * The first `}}` closes a slot, so `}}` inside a string literal needs no escaping but `{{` does not
 * nest.
 */
export function parseTemplate(text: string): TemplatePart[] {
  const parts: TemplatePart[] = [];
  let rest = text;
  while (rest !== "") {
    const open = rest.indexOf("{{");
    if (open < 0) {
      parts.push({ kind: "text", value: rest });
      break;
    }
    const close = rest.indexOf("}}", open + 2);
    if (close < 0) {
      parts.push({ kind: "text", value: rest });
      break;
    }
    if (open > 0) parts.push({ kind: "text", value: rest.slice(0, open) });
    parts.push({ kind: "code", value: rest.slice(open + 2, close) });
    rest = rest.slice(close + 2);
  }
  return parts;
}

/** Every `$name` a template reads, in order of first appearance, minus the built-ins. */
export function templateVariables(field: DynamicText | undefined): string[] {
  if (!isTemplate(field)) return [];
  const names: string[] = [];
  for (const part of parseTemplate(fieldText(field))) {
    if (part.kind !== "code") continue;
    for (const match of part.value.matchAll(REFERENCE))
      if (!names.includes(match[1]!) && !BUILTIN_TEMPLATE_VARIABLES.includes(match[1] as typeof BUILTIN_TEMPLATE_VARIABLES[number]))
        names.push(match[1]!);
  }
  return names;
}

/**
 * A reference to another node's result: `$('LLM Call')` or `$("Get ticket details")`. The name is
 * the node's label, quoted like a string, so an expression reads a result without a wire.
 */
const NODE_REFERENCE = /\$\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1\s*\)/g;

/** The label inside a quoted reference, with the escapes the quoting introduced removed. */
function referenceName(quote: string, body: string): string {
  if (quote === '"') { try { return JSON.parse(`"${body}"`); } catch { /* fall through */ } }
  return body.replace(/\\(.)/g, "$1");
}

/** Every node label a template reads through `$('…')`, in order of first appearance. */
export function templateNodeRefs(field: DynamicText | undefined): string[] {
  if (!isTemplate(field)) return [];
  const names: string[] = [];
  for (const part of parseTemplate(fieldText(field))) {
    if (part.kind !== "code") continue;
    for (const match of part.value.matchAll(NODE_REFERENCE)) {
      const name = referenceName(match[1]!, match[2]!);
      if (!names.includes(name)) names.push(name);
    }
  }
  return names;
}

/**
 * Whether a template is usable before it ever runs: balanced braces, no empty slot, and every slot
 * a JavaScript expression. Compiling with `new Function` costs nothing and needs no parser; where
 * a page forbids it, the slot is simply not checked in the browser and the server still refuses it.
 */
export function checkTemplate(field: DynamicText | undefined, label: string): string | null {
  const text = fieldText(field);
  if (!isTemplate(field)) return null;
  for (let i = text.indexOf("{{"); i >= 0;) {
    const close = text.indexOf("}}", i + 2);
    if (close < 0) return `${label}: “${text.slice(i, i + 24)}” is missing its “}}”.`;
    const code = text.slice(i + 2, close);
    if (code.trim() === "") return `${label}: an empty {{ }} slot renders nothing — remove it or fill it.`;
    if (code.includes("{{")) return `${label}: “{{” cannot open inside an expression.`;
    try {
      new Function(`(${code})`);
    } catch {
      return `${label}: “${code.trim().slice(0, 48)}” is not a JavaScript expression.`;
    }
    i = text.indexOf("{{", close + 2);
  }
  return null;
}

/** One evaluated slot as text: strings stay themselves, structured values arrive as readable JSON. */
export function textOfValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  return JSON.stringify(value, null, 2) ?? "";
}

/**
 * Values an expression may read: everything wired into the node under `$port`, the run clock as
 * `$now` / `$today`, `$json` — the node's packed JSON input when it has one, otherwise every input
 * as a bundle — and `$upstream`, the results of the nodes that already ran, keyed by label and
 * reached as `$('Node')`. Both objects are handed to the sandbox as text and parsed *inside* it, so
 * an expression navigates them as real objects (`$json.title`, `$('Get ticket details').json.title`)
 * without any host object ever entering the sandbox. Freezing the clock per run keeps a rerun of the
 * same snapshot rendering the same text.
 */
export function expressionScope(
  inputs: Record<string, string>, clock: { now: string; today: string },
  upstream: Record<string, Record<string, unknown>> = {},
): Record<string, string> {
  const packed = inputs.json;
  const bundle = packed ?? JSON.stringify(inputs, null, 2);
  const scope: Record<string, string> = {
    $json: bundle, $jsonText: bundle, $upstreamText: JSON.stringify(upstream),
    $now: clock.now, $today: clock.today,
  };
  for (const [port, value] of Object.entries(inputs)) scope[`$${port}`] = value;
  return scope;
}

/** Fills a template. Plain fields come back unchanged; a slot that throws aborts the node. */
export function renderTemplate(
  field: DynamicText | undefined, scope: Record<string, string>, evaluate: ExpressionEvaluator
): string {
  if (!isTemplate(field)) return fieldText(field);
  let rendered = "";
  for (const part of parseTemplate(fieldText(field)))
    rendered += part.kind === "text" ? part.value : textOfValue(evaluate(part.value, scope));
  return rendered;
}

/**
 * Fills a template with the page's own `new Function`, for previews only: it runs in the browser's
 * realm rather than the worker's sandbox, so it is used on text the worker has already evaluated
 * successfully, and never to decide what a run does.
 */
export const previewEvaluator: ExpressionEvaluator = (code, scope) => {
  // `$json` is parsed in the body, so it arrives as text rather than as one of the parameters.
  // `$('Node')` reads `$upstream`, which is already a JSON string.
  const entries = Object.entries(scope).filter(([name]) => name !== "$json");
  return new Function(...entries.map(([name]) => name),
    `"use strict"; const $json = (() => { try { return JSON.parse($jsonText); } catch { return $jsonText; } })();
     const $upstream = JSON.parse($upstreamText);
     const $ = (name) => {
       if (!Object.hasOwn($upstream, name)) throw new Error(\`No earlier node is named “\${name}”.\`);
       return $upstream[name];
     };
     return (${code});`,
  )(...entries.map(([, value]) => value));
};

/** A template previewed against real values: the rendered text, or why it could not render. */
export type TemplatePreview = { ok: true; text: string } | { ok: false; error: string };

/**
 * A preview of a template against real values — the last run's inputs, normally. A slot whose port
 * was not wired then fails, and the reason comes back as data: an editor should say “this needs a
 * `title` wire” rather than go blank or throw at its caller.
 */
export function previewTemplate(field: DynamicText | undefined, scope: Record<string, string>): TemplatePreview {
  try {
    return { ok: true, text: renderTemplate(field, scope, previewEvaluator) };
  } catch (err) {
    const message = err instanceof Error ? err.message : "expression failed";
    return { ok: false, error: message.replace(/^ReferenceError:\s*/, "").split("\n")[0]! };
  }
}

/** Reusable text a project keeps so the same prompt is written once, not pasted per pipeline. */
export interface PromptTemplate {
  id: string;
  name: string;
  text: string;
  createdAt: string;
}

export const templateName = z.string().trim().min(1).max(60);
export const createPromptTemplateSchema = z.object({
  name: templateName,
  text: z.string().trim().min(1).max(8000),
});
export const editPromptTemplateSchema = z.object({
  name: templateName.optional(),
  text: z.string().trim().min(1).max(8000).optional(),
}).refine(value => Object.keys(value).length > 0, "Supply at least one field.");

/** Whether text is worth switching a field to template mode for. */
export function hasSlots(text: string): boolean {
  return text.includes("{{");
}
