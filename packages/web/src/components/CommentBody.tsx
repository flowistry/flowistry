import { memo, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import DOMPurify from "dompurify";
import { Marked } from "marked";
import type { ImageSource } from "./useDescriptionImages.js";
import { isProjectImage, projectImageReferences } from "../projectImage.js";
import ImageLightbox from "./ImageLightbox.js";
import MarkdownCodeBlock from "./MarkdownCodeBlock.js";
import "./comments.css";

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const projectImage: ImageSource = url => isProjectImage(url) ? url : null;
const parser = (resolve: ImageSource) => new Marked({
  gfm: true, breaks: true,
  renderer: {
    // Treat pasted HTML as code/text and avoid fetching remote images from a ticket.
    html: token => escape(token.text),
    image: token => resolve(token.href) ? false : escape(token.raw),
  },
});

const markdown = parser(projectImage);

// Keep constructs outside the rich editor's schema in source mode so edits can't silently drop them.
export function needsSource(text: string, resolve: ImageSource = projectImage): boolean {
  let source = false;
  markdown.walkTokens(markdown.lexer(text), token => {
    if (token.type === "html" || (token.type === "image" && !resolve(token.href))) source = true;
  });
  return source;
}

/** Replace bare project image URLs in rendered prose with image elements, skipping code and explicit links. */
function embedProjectImages(fragment: DocumentFragment, resolve: ImageSource) {
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node instanceof Text && node.parentElement?.closest("pre, code, a") === null) nodes.push(node);
  }
  for (const node of nodes) {
    const text = node.data;
    const refs = projectImageReferences(text).filter(ref => resolve(ref.url) !== null);
    if (refs.length === 0) continue;
    const replacement = document.createDocumentFragment();
    let cursor = 0;
    for (const ref of refs) {
      if (ref.start > cursor) replacement.append(text.slice(cursor, ref.start));
      const image = document.createElement("img");
      image.setAttribute("src", ref.url);
      image.setAttribute("alt", "Image");
      replacement.append(image);
      cursor = ref.end;
    }
    if (cursor < text.length) replacement.append(text.slice(cursor));
    node.replaceWith(replacement);
  }
}

function renderMarkdown(text: string, resolve: ImageSource) {
  const renderer = resolve === projectImage ? markdown : parser(resolve);
  const fragment = DOMPurify.sanitize(renderer.parse(text, { async: false }), {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: ["p", "br", "strong", "em", "del", "h1", "h2", "h3", "h4", "h5", "h6", "hr",
      "a", "img", "pre", "code", "blockquote", "ol", "ul", "li", "input", "table", "thead", "tbody", "tr", "th", "td"],
    ALLOWED_ATTR: ["href", "src", "alt", "title", "start", "type", "disabled", "checked", "class"],
    ADD_URI_SAFE_ATTR: ["start", "type", "disabled", "checked"],
    ALLOWED_URI_REGEXP: /^(?:https?:\/\/|mailto:|\/(?!\/)|#)/i,
  }) ?? document.createDocumentFragment();
  embedProjectImages(fragment, resolve);
  for (const image of fragment.querySelectorAll("img")) {
    const src = resolve(image.getAttribute("src") ?? "");
    const fallback = () => image.replaceWith(document.createTextNode(`[Image unavailable: ${image.alt || "attachment"}]`));
    if (!src) { fallback(); continue; }
    image.addEventListener("error", fallback, { once: true });
    if (src !== image.getAttribute("src")) image.setAttribute("src", src);
    image.setAttribute("role", "button");
    image.tabIndex = 0;
    image.setAttribute("aria-label", image.alt ? `Open image: ${image.alt}` : "Open image");
  }
  // Mount interactive blocks in place, preserving Markdown nesting (lists, quotes, etc.).
  const blocks = [];
  for (const element of fragment.querySelectorAll("pre > code")) {
    const code = element.textContent.replace(/\n$/, "");
    if (code.length > 50_000) continue;
    const tag = element.className.replace(/^language-/, "");
    const host = document.createElement("div");
    element.parentElement!.replaceWith(host);
    blocks.push(createPortal(<MarkdownCodeBlock code={code} tag={tag} />, host, blocks.length));
  }
  return { nodes: Array.from(fragment.childNodes), blocks };
}

interface MarkdownToken {
  type?: string;
  text?: string;
  tokens?: MarkdownToken[];
  items?: MarkdownToken[];
  header?: MarkdownToken[];
  rows?: MarkdownToken[][];
}
function tokenText(token: MarkdownToken): string {
  if (token.type === "br" || token.type === "space") return " ";
  if (token.type === "list") return (token.items ?? []).map(tokenText).join(" ");
  if (token.type === "table") return [...(token.header ?? []), ...(token.rows ?? []).flat()].map(tokenText).join(" ");
  if (token.tokens?.length) return token.tokens.map(tokenText).join("");
  if (token.items?.length) return token.items.map(tokenText).join(" ");
  return token.text ?? "";
}
/** One-line plain text for compact previews such as the board action menu. */
export function markdownSummary(text: string): string {
  return markdown.lexer(text).map(token => tokenText(token as MarkdownToken)).join(" ")
    .replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

/** Shared by ticket descriptions, comments, approvals and Markdown previews. */
export default memo(function CommentBody({ text, resolve = projectImage, compact = false }: {
  text: string; resolve?: ImageSource | undefined; compact?: boolean | undefined;
}) {
  const body = useRef<HTMLDivElement>(null);
  const { nodes, blocks } = useMemo(() => renderMarkdown(text, resolve), [text, resolve]);
  const [viewer, setViewer] = useState<{ src: string; alt: string } | null>(null);
  useLayoutEffect(() => { body.current!.replaceChildren(...nodes); }, [nodes]);
  function openImage(image: HTMLImageElement) {
    const src = image.currentSrc || image.getAttribute("src") || "";
    if (src === "") return;
    setViewer({ src, alt: image.alt });
  }
  function onClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof HTMLImageElement)) return;
    event.preventDefault();
    event.stopPropagation();
    openImage(event.target);
  }
  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (!(event.target instanceof HTMLImageElement)) return;
    event.preventDefault();
    openImage(event.target);
  }
  return <>
    <div ref={body} className={`comment-body viewable-images -m-1 overflow-x-auto p-1${compact ? " compact" : ""}`} onClick={onClick} onKeyDown={onKeyDown} />
    {blocks}
    {viewer !== null && <ImageLightbox images={[viewer]} onClose={() => setViewer(null)} />}
  </>;
});
