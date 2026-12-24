import { common, createLowlight } from "lowlight";
import { refractor } from "refractor/core";
import tsx from "refractor/tsx";

const highlighter = createLowlight(common);
refractor.register(tsx);
const jsxLanguages = new Set(["tsx", "jsx"]);

/** Bound the work of guessing a language for unlabelled Markdown snippets. */
export function detectCodeLanguage(code: string): string {
  try {
    const { data } = highlighter.highlightAuto(code.slice(0, 2000));
    if (data?.language && (data.relevance ?? 0) >= 2) return data.language;
  } catch { /* Keep the block readable if a grammar cannot parse the snippet. */ }
  return "plaintext";
}

const prismClasses: Record<string, string> = {
  keyword: "hljs-keyword",
  boolean: "hljs-literal",
  number: "hljs-number",
  string: "hljs-string",
  "attr-value": "hljs-string",
  regex: "hljs-regexp",
  comment: "hljs-comment",
  tag: "hljs-tag",
  "class-name": "hljs-type",
  "attr-name": "hljs-attr",
  function: "hljs-title",
  "function-variable": "hljs-title",
  "known-class-name": "hljs-type",
  builtin: "hljs-built_in",
  operator: "hljs-operator",
  punctuation: "hljs-punctuation",
  property: "hljs-property",
  constant: "hljs-variable",
  decorator: "hljs-meta",
};

export interface CodeToken {
  text: string;
  className: string;
}

interface HastNode {
  type: string;
  value?: string;
  properties?: { className?: unknown };
  children?: HastNode[];
}

/** The innermost highlighting class for a HAST element, falling back to inherited classes. */
function scopeClasses(node: HastNode, classes: string[]): string[] {
  const own = node.type === "element" ? node.properties?.className : undefined;
  const names = Array.isArray(own) ? own.map(String) : [];
  // Flat rendered spans should carry the innermost scope, not every ancestor.
  const semantic = names.includes("token")
    ? names.map(name => prismClasses[name]).filter((name): name is string => Boolean(name)).slice(-1)
    : names.filter(name => name.startsWith("hljs-"));
  return names.includes("token") ? semantic : semantic.length > 0 ? semantic : classes;
}

function visit(node: HastNode, classes: string[], lines: CodeToken[][]): void {
  if (node.type === "text") {
    const parts = (node.value ?? "").split("\n");
    parts.forEach((text, index) => {
      if (index > 0) lines.push([]);
      if (text !== "") lines[lines.length - 1]!.push({ text, className: classes.join(" ") });
    });
    return;
  }
  if (node.type !== "root" && node.type !== "element") return;
  const next = scopeClasses(node, classes);
  for (const child of node.children ?? []) visit(child, next, lines);
}

function flatten(node: HastNode, classes: string[], tokens: CodeToken[]): void {
  if (node.type === "text") {
    const text = node.value ?? "";
    if (text !== "") tokens.push({ text, className: classes.join(" ") });
    return;
  }
  if (node.type !== "root" && node.type !== "element") return;
  const next = scopeClasses(node, classes);
  for (const child of node.children ?? []) flatten(child, next, tokens);
}

/** Tokenizes a snippet without splitting lines, preserving newlines in the token text. */
export function highlightCodeTokens(code: string, language: string): CodeToken[] {
  if (code === "") return [];
  if (language === "plaintext" || !(jsxLanguages.has(language) || highlighter.registered(language)))
    return [{ text: code, className: "" }];
  try {
    const tree = (jsxLanguages.has(language)
      ? refractor.highlight(code, language)
      : highlighter.highlight(language, code)) as unknown as HastNode;
    const tokens: CodeToken[] = [];
    flatten(tree, [], tokens);
    return tokens.length > 0 ? tokens : [{ text: code, className: "" }];
  } catch {
    return [{ text: code, className: "" }];
  }
}

/** Maps a file path to a lowlight/refractor language id. Unknown files stay plaintext. */
export function codeLanguage(path: string): string {
  const name = path.split("/").pop()?.toLowerCase() ?? "";
  if ([".bashrc", ".zshrc", ".bash_profile"].includes(name)) return "bash";
  const ext = name.includes(".") ? name.split(".").pop() ?? "" : "";
  const languages: Record<string, string> = {
    ts: "typescript", tsx: "tsx", mts: "typescript", cts: "typescript",
    js: "javascript", jsx: "jsx", mjs: "javascript", cjs: "javascript",
    cs: "csharp", json: "json", jsonc: "json",
    html: "xml", htm: "xml", xml: "xml", svg: "xml", csproj: "xml", props: "xml",
    css: "css", scss: "scss", less: "less",
    py: "python", java: "java", kt: "kotlin", kts: "kotlin",
    go: "go", rs: "rust", cpp: "cpp", cc: "cpp", hpp: "cpp", c: "c", h: "c",
    sql: "sql", yaml: "yaml", yml: "yaml", sh: "bash", bash: "bash", zsh: "bash",
    md: "markdown", rb: "ruby", php: "php", swift: "swift",
    graphql: "graphql", gql: "graphql", ini: "ini", toml: "ini",
  };
  return languages[ext] ?? "plaintext";
}

function plainLines(code: string): CodeToken[][] {
  return code.split("\n").map(text => [{ text, className: "" }]);
}

/**
 * Tokenizes source text line by line. Runs in a Web Worker for normal-sized files; fall back to
 * plain text when the language is unknown, the file is large, or highlighting throws.
 */
export function highlightCodeLines(code: string, language: string): CodeToken[][] {
  if (language === "plaintext" || !(jsxLanguages.has(language) || highlighter.registered(language))) {
    return plainLines(code);
  }
  try {
    const tree = (jsxLanguages.has(language)
      ? refractor.highlight(code, language)
      : highlighter.highlight(language, code)) as unknown as HastNode;
    const lines: CodeToken[][] = [[]];
    visit(tree, [], lines);
    return lines;
  } catch {
    return plainLines(code);
  }
}
