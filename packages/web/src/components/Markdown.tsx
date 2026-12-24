import type { ReactNode } from "react";

/**
 * A deliberately small Markdown renderer for previews: headings, lists, quotes, code fences, rules
 * and inline emphasis/links. It builds React nodes rather than HTML strings, so nothing rendered
 * here can inject markup, and links are limited to http(s), relative paths and anchors.
 */

const SAFE_LINK = /^(https?:\/\/|\/|#|mailto:)/i;

const INLINE = /(`[^`]*`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(~~[^~]+~~)|(\*[^*\n]+\*)|(_[^_\n]+_)|(\[[^\]]*\]\([^)\s]+\))/g;

const inline = (text: string, prefix: string): ReactNode[] => {
  const nodes: ReactNode[] = [];
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${prefix}-${index++}`;
    if (match[1] !== undefined) {
      nodes.push(<code key={key} className="rounded bg-slate-200/70 px-1 py-px font-mono text-[11px] text-slate-700 dark:bg-neutral-800 dark:text-neutral-200">
        {token.slice(1, -1)}</code>);
    } else if (match[2] !== undefined || match[3] !== undefined) {
      nodes.push(<strong key={key} className="font-semibold text-slate-800 dark:text-neutral-100">{inline(token.slice(2, -2), key)}</strong>);
    } else if (match[4] !== undefined) {
      nodes.push(<del key={key} className="text-slate-400 dark:text-neutral-500">{inline(token.slice(2, -2), key)}</del>);
    } else if (match[5] !== undefined || match[6] !== undefined) {
      nodes.push(<em key={key}>{inline(token.slice(1, -1), key)}</em>);
    } else {
      const link = /^\[([^\]]*)\]\(([^)\s]+)\)$/.exec(token)!;
      const label = link[1] ?? "";
      const href = link[2] ?? "";
      nodes.push(SAFE_LINK.test(href)
        ? <a key={key} href={href} target="_blank" rel="noreferrer noopener"
            className="text-indigo-600 underline decoration-indigo-300 underline-offset-2 hover:decoration-indigo-500 dark:text-indigo-400 dark:decoration-indigo-500/50">
            {inline(label, key)}</a>
        : token);
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
};

const isBlockStart = (line: string): boolean =>
  line.trim() === "" || /^```/.test(line) || /^#{1,6}\s/.test(line) || /^>/.test(line)
  || /^\s*([-*+]|\d+[.)])\s+/.test(line) || /^\s*([-*_])\1{2,}\s*$/.test(line);

export default function Markdown({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  let key = 0;

  while (index < lines.length) {
    const line = lines[index]!;
    if (line.trim() === "") { index++; continue; }

    const fence = /^```\s*(\w*)\s*$/.exec(line);
    if (fence !== null) {
      const body: string[] = [];
      index++;
      while (index < lines.length && !/^```\s*$/.test(lines[index]!)) body.push(lines[index++]!);
      if (index < lines.length) index++;
      blocks.push(<pre key={key++} className="overflow-x-auto rounded-md bg-slate-100 p-2 font-mono text-[11px] leading-5 text-slate-700 dark:bg-neutral-950/60 dark:text-neutral-200">
        <code>{body.join("\n")}</code></pre>);
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading !== null) {
      const level = heading[1]!.length;
      blocks.push(<p key={key++} role="heading" aria-level={level}
        className={`font-semibold text-slate-800 dark:text-neutral-100 ${
          level <= 2 ? "text-sm" : "text-xs"} ${blocks.length === 0 ? "" : "mt-3"}`}>
        {inline(heading[2]!, `h${key}`)}</p>);
      index++;
      continue;
    }

    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      blocks.push(<hr key={key++} className="my-2 border-slate-200 dark:border-neutral-800" />);
      index++;
      continue;
    }

    if (/^>/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^>/.test(lines[index]!)) quote.push(lines[index++]!.replace(/^>\s?/, ""));
      blocks.push(<blockquote key={key++}
        className="border-l-2 border-slate-300 pl-2 text-slate-500 dark:border-neutral-700 dark:text-neutral-400">
        <span className="whitespace-pre-wrap">{inline(quote.join("\n"), `q${key}`)}</span></blockquote>);
      continue;
    }

    const item = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (item !== null) {
      const ordered = /\d/.test(item[1]!);
      const items: string[] = [];
      while (index < lines.length) {
        const next = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(lines[index]!);
        if (next === null || /\d/.test(next[1]!) !== ordered) break;
        items.push(next[2]!);
        index++;
      }
      const List = ordered ? "ol" : "ul";
      blocks.push(<List key={key++}
        className={`space-y-0.5 pl-4 ${ordered ? "list-decimal" : "list-disc"} marker:text-slate-400 dark:marker:text-neutral-600`}>
        {items.map((entry, i) => <li key={i}>{inline(entry, `l${key}-${i}`)}</li>)}
      </List>);
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length && !isBlockStart(lines[index]!)) paragraph.push(lines[index++]!);
    if (paragraph.length === 0) { index++; continue; }
    blocks.push(<p key={key++} className={blocks.length === 0 ? "whitespace-pre-wrap" : "mt-2 whitespace-pre-wrap"}>
      {inline(paragraph.join("\n"), `p${key}`)}</p>);
  }

  return <div className="text-xs leading-5 text-slate-700 dark:text-neutral-200">{blocks}</div>;
}
