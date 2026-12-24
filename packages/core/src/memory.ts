import { z } from "zod";

/**
 * Project memory: the knowledge a pipeline needs to work in this project's terms. It is deliberately
 * small and typed — facts are key/values, pages are documents with fixed sections per kind — so a
 * pipeline can ask for exactly what it needs instead of receiving a pile of prose.
 *
 * Every entry carries its provenance and a `verifiedAt` clock. Retrieval can therefore tell the
 * difference between “the test command is X” and “the test command was X six months ago”.
 */

export const memoryKinds = [
  "fact", "process", "done", "conventions", "architecture", "decision", "glossary", "episode",
] as const;
export type MemoryKind = (typeof memoryKinds)[number];

export const MEMORY_KIND_LABELS: Record<MemoryKind, string> = {
  fact: "Facts", process: "Processes", done: "Definition of Done", conventions: "Conventions",
  architecture: "Architecture", decision: "Decisions", glossary: "Glossary", episode: "Episodes",
};

/** The sections each page kind is made of. Facts have none; an episode is written by a run. */
export const MEMORY_KIND_SECTIONS: Record<MemoryKind, readonly string[]> = {
  fact: [],
  process: ["Trigger", "Steps", "Roles", "Done criteria", "Escalation"],
  done: ["Checklist", "Why it matters"],
  conventions: ["Code", "Commits & PRs", "Naming", "Testing"],
  architecture: ["Components", "Boundaries", "Stack"],
  decision: ["Context", "Decision", "Consequences"],
  glossary: ["Terms"],
  episode: ["What happened", "Decisions"],
};

/** How long an entry stays trusted after it was verified. */
export const DEFAULT_TTL_DAYS: Record<MemoryKind, number> = {
  fact: 90, process: 180, done: 365, conventions: 180, architecture: 180,
  decision: 3650, glossary: 365, episode: 365,
};

export const memoryEntryStatuses = ["active", "proposed", "archived"] as const;
export type MemoryEntryStatus = (typeof memoryEntryStatuses)[number];
export const memorySourceTypes = ["manual", "ticket", "run", "sync"] as const;
export type MemorySourceType = (typeof memorySourceTypes)[number];

/** One entry of a project's memory. */
export interface MemoryEntry {
  id: string;
  kind: MemoryKind;
  /** Stable address a pipeline asks for, e.g. `stack` or `process/refinement`. */
  key: string;
  title: string;
  summary: string;
  /** Facts only: the value itself. */
  value: string | null;
  /** Page kinds only: one string per declared section. */
  sections: Record<string, string>;
  sourceType: MemorySourceType;
  status: MemoryEntryStatus;
  /** When a human last confirmed this is still true. */
  verifiedAt: string;
  ttlDays: number;
  updatedAt: string;
}

const keySchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,79}$/);

export const createMemoryEntrySchema = z.object({
  kind: z.enum(memoryKinds),
  key: keySchema,
  title: z.string().trim().min(1).max(120),
  summary: z.string().max(600).optional(),
  value: z.string().max(4000).optional(),
  sections: z.record(z.string().max(80), z.string().max(8000)).optional(),
  ttlDays: z.number().int().min(1).max(3650).optional(),
});
export type CreateMemoryEntry = z.infer<typeof createMemoryEntrySchema>;

export const editMemoryEntrySchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  summary: z.string().max(600).optional(),
  value: z.string().max(4000).optional(),
  sections: z.record(z.string().max(80), z.string().max(8000)).optional(),
  ttlDays: z.number().int().min(1).max(3650).optional(),
  status: z.enum(memoryEntryStatuses).optional(),
  /** Bump to “still true”, or set an explicit date. */
  verify: z.boolean().optional(),
});
export type EditMemoryEntry = z.infer<typeof editMemoryEntrySchema>;

// ---------------------------------------------------------------------------
// What a pipeline asks for
// ---------------------------------------------------------------------------

export const memoryRequirementSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("facts"), keys: z.array(keySchema).min(1).max(20), required: z.boolean().optional() }),
  z.object({ type: z.literal("page"), key: keySchema, required: z.boolean().optional() }),
  z.object({ type: z.literal("search"), query: z.string().trim().min(1).max(300), limit: z.number().int().min(1).max(10).optional() }),
  z.object({ type: z.literal("recent"), limit: z.number().int().min(1).max(20).optional(), days: z.number().int().min(1).max(3650).optional() }),
]);
export type MemoryRequirement = z.infer<typeof memoryRequirementSchema>;

/** What a fresh Memory node asks for: the facts nearly every step needs, and the process page. */
export const DEFAULT_MEMORY_REQUIREMENTS: readonly MemoryRequirement[] = [
  { type: "facts", keys: ["stack", "testCommand"], required: true },
  { type: "page", key: "process/refinement" },
  { type: "search", query: "definition of done", limit: 2 },
];

/** A cited, freshness-checked slice of memory, ready to be handed to a model. */
export interface MemoryBundle {
  facts: Record<string, { value: string; verifiedAt: string; source: MemorySourceType }>;
  pages: { key: string; kind: MemoryKind; title: string; summary: string; sections: Record<string, string>; verifiedAt: string }[];
  snippets: { text: string; from: string; score: number }[];
  episodes: { key: string; title: string; summary: string; updatedAt: string }[];
  /** Required entries that are absent or empty. */
  missing: string[];
  /** Required entries older than their TTL. */
  stale: string[];
  /** The bundle rendered for a prompt, bounded in length. */
  text: string;
}

const DAY_MS = 86_400_000;
const BUNDLE_TEXT_LIMIT = 6_000;

const isStale = (entry: MemoryEntry, now: number): boolean =>
  new Date(entry.verifiedAt).getTime() + entry.ttlDays * DAY_MS < now;

/** Every string a search requirement can match. */
function haystack(entry: MemoryEntry): string {
  return [entry.key, entry.title, entry.summary, entry.value ?? "", ...Object.values(entry.sections)].join("\n").toLowerCase();
}

/** The first readable line of a page, for snippets and summaries. */
function gist(entry: MemoryEntry): string {
  if (entry.summary.trim() !== "") return entry.summary.trim();
  if ((entry.value ?? "").trim() !== "") return entry.value!.trim();
  const section = Object.entries(entry.sections).find(([, text]) => text.trim() !== "");
  return section === undefined ? "" : `${section[0]}: ${section[1].trim()}`;
}

/** Renders the bundle as text a model can read, cut at a length that leaves room for the prompt. */
function renderBundle(bundle: Omit<MemoryBundle, "text">): string {
  const parts: string[] = [];
  const facts = Object.entries(bundle.facts);
  if (facts.length > 0)
    parts.push(`# Project facts\n${facts.map(([key, fact]) => `- ${key}: ${fact.value} (verified ${fact.verifiedAt.slice(0, 10)})`).join("\n")}`);
  for (const page of bundle.pages) {
    const sections = Object.entries(page.sections).filter(([, text]) => text.trim() !== "");
    parts.push(`# ${page.title} (${page.key})\n${[page.summary, ...sections.map(([heading, text]) => `## ${heading}\n${text}`)]
      .filter(part => part.trim() !== "").join("\n")}`);
  }
  if (bundle.snippets.length > 0)
    parts.push(`# Related notes\n${bundle.snippets.map(snippet => `- [${snippet.from}] ${snippet.text}`).join("\n")}`);
  if (bundle.episodes.length > 0)
    parts.push(`# Recent work\n${bundle.episodes.map(episode => `- ${episode.title}: ${episode.summary}`).join("\n")}`);
  const text = parts.join("\n\n");
  return text.length > BUNDLE_TEXT_LIMIT ? `${text.slice(0, BUNDLE_TEXT_LIMIT)}…` : text;
}

/**
 * Assembles the requested slice of memory. Pure: the worker loads the project's active entries and
 * this decides what is present, what is missing, what is stale, and what a model sees.
 */
export function assembleMemoryBundle(
  requirements: readonly MemoryRequirement[], entries: readonly MemoryEntry[], now = new Date(),
): MemoryBundle {
  const active = entries.filter(entry => entry.status === "active");
  const byKey = new Map(active.map(entry => [entry.key, entry]));
  const bundle: Omit<MemoryBundle, "text"> = { facts: {}, pages: [], snippets: [], episodes: [], missing: [], stale: [] };
  const nowMs = now.getTime();

  for (const requirement of requirements) {
    if (requirement.type === "facts") {
      for (const key of requirement.keys) {
        const entry = byKey.get(key);
        if (entry === undefined || entry.kind !== "fact" || (entry.value ?? "").trim() === "") {
          if (requirement.required === true && !bundle.missing.includes(key)) bundle.missing.push(key);
          continue;
        }
        bundle.facts[key] = { value: entry.value ?? "", verifiedAt: entry.verifiedAt, source: entry.sourceType };
        if (requirement.required === true && isStale(entry, nowMs) && !bundle.stale.includes(key)) bundle.stale.push(key);
      }
    } else if (requirement.type === "page") {
      const entry = byKey.get(requirement.key);
      if (entry === undefined || entry.kind === "fact") {
        if (requirement.required === true && !bundle.missing.includes(requirement.key)) bundle.missing.push(requirement.key);
        continue;
      }
      bundle.pages.push({
        key: entry.key, kind: entry.kind, title: entry.title, summary: entry.summary,
        sections: entry.sections, verifiedAt: entry.verifiedAt,
      });
      if (requirement.required === true && isStale(entry, nowMs) && !bundle.stale.includes(entry.key)) bundle.stale.push(entry.key);
    } else if (requirement.type === "search") {
      const terms = requirement.query.toLowerCase().split(/\s+/).filter(term => term.length > 2);
      const scored = active
        .filter(entry => entry.kind !== "fact")
        .map(entry => {
          const text = haystack(entry);
          const score = terms.reduce((sum, term) => sum + (text.includes(term) ? 1 : 0), 0);
          return { entry, score };
        })
        .filter(hit => hit.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, requirement.limit ?? 3);
      for (const hit of scored) {
        if (bundle.snippets.some(snippet => snippet.from === hit.entry.key)) continue;
        bundle.snippets.push({ text: gist(hit.entry), from: hit.entry.key, score: hit.score });
      }
    } else {
      const limit = requirement.limit ?? 5;
      const cutoff = requirement.days === undefined ? 0 : nowMs - requirement.days * DAY_MS;
      const recent = active
        .filter(entry => entry.kind === "episode" && new Date(entry.updatedAt).getTime() >= cutoff)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, limit);
      for (const entry of recent)
        bundle.episodes.push({ key: entry.key, title: entry.title, summary: gist(entry), updatedAt: entry.updatedAt });
    }
  }

  return { ...bundle, text: renderBundle(bundle) };
}

/** The entries a project starts with: the facts and pages a factory needs on day one. */
export function defaultMemoryEntries(): readonly {
  kind: MemoryKind; key: string; title: string; summary: string; ttlDays: number;
}[] {
  return [
    { kind: "fact", key: "stack", title: "Tech stack", ttlDays: DEFAULT_TTL_DAYS.fact,
      summary: "Languages, frameworks and runtime this project uses." },
    { kind: "fact", key: "testCommand", title: "How to run tests", ttlDays: DEFAULT_TTL_DAYS.fact,
      summary: "The command CI and agents run to verify a change." },
    { kind: "fact", key: "branchPattern", title: "Branch naming", ttlDays: DEFAULT_TTL_DAYS.fact,
      summary: "Pattern for feature and fix branches, e.g. feat/<ticket>-<slug>." },
    { kind: "fact", key: "defaultBranch", title: "Default branch", ttlDays: DEFAULT_TTL_DAYS.fact,
      summary: "The branch finished work lands on." },
    { kind: "process", key: "process/refinement", title: "Requirement refinement", ttlDays: DEFAULT_TTL_DAYS.process,
      summary: "How a raw request becomes an agreed, testable requirement." },
    { kind: "process", key: "process/implementation", title: "Implementation", ttlDays: DEFAULT_TTL_DAYS.process,
      summary: "How work is picked up, built and handed to review." },
    { kind: "done", key: "done", title: "Definition of Done", ttlDays: DEFAULT_TTL_DAYS.done,
      summary: "The checklist a change must pass before it is complete." },
    { kind: "conventions", key: "conventions/code", title: "Code conventions", ttlDays: DEFAULT_TTL_DAYS.conventions,
      summary: "Style, structure and review rules for code." },
    { kind: "conventions", key: "conventions/testing", title: "Testing conventions", ttlDays: DEFAULT_TTL_DAYS.conventions,
      summary: "What is tested, how, and where tests live." },
    { kind: "architecture", key: "architecture/overview", title: "Architecture overview", ttlDays: DEFAULT_TTL_DAYS.architecture,
      summary: "Components, their boundaries and the stack beneath them." },
    { kind: "glossary", key: "glossary", title: "Glossary", ttlDays: DEFAULT_TTL_DAYS.glossary,
      summary: "Domain terms this project uses, and what they mean here." },
  ];
}
