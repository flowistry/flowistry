import { checkTemplate, type DynamicText } from "@flowistry/core";
import { highlightCodeTokens, type CodeToken } from "./codeHighlight.js";

/** Repair only broken Markdown-escaped slots, leaving valid JS escapes and prose untouched. */
export function repairPrompt(field: DynamicText | undefined): DynamicText | undefined {
  if (typeof field !== "object" || !field.text.includes("\\")) return field;
  const text = field.text.replace(/\{\{[\s\S]*?\}\}/g, slot => {
    if (!checkTemplate({ text: slot, dynamic: true }, "Prompt")) return slot;
    const literal = slot.replace(/\\([\\`*_[\]~])/g, "$1");
    return checkTemplate({ text: literal, dynamic: true }, "Prompt") ? slot : literal;
  });
  return text === field.text ? field : { ...field, text };
}

/** Preserve offsets for both the textarea overlay and rich-text inline decorations. */
export function templateTokens(text: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  const push = (text: string, className = "") => { if (text) tokens.push({ text, className }); };
  let offset = 0;
  // Highlight an unfinished slot too, without adding a synthetic closing delimiter.
  for (const slot of text.matchAll(/\{\{([\s\S]*?)(\}\}|$)/g)) {
    push(text.slice(offset, slot.index));
    push("{{", "template-brace");
    for (const token of highlightCodeTokens(slot[1]!, "javascript")) {
      if (token.className) { tokens.push(token); continue; }
      let start = 0;
      for (const match of token.text.matchAll(/\$[\w$]*|\.[a-zA-Z_][\w$]*/g)) {
        push(token.text.slice(start, match.index));
        push(match[0], match[0].startsWith("$") ? "template-var" : "hljs-property");
        start = match.index + match[0].length;
      }
      push(token.text.slice(start));
    }
    push(slot[2]!, "template-brace");
    offset = slot.index + slot[0].length;
  }
  push(text.slice(offset));
  return tokens;
}
