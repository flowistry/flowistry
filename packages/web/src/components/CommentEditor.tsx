import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ComponentPropsWithoutRef, type ReactNode, type Ref } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import type { Editor, JSONContent } from "@tiptap/core";
import { TextSelection, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { StarterKit } from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { Image } from "@tiptap/extension-image";
import { Paragraph } from "@tiptap/extension-paragraph";
import type { Organization, Project } from "@flowistry/core";
import { cleanupRemovedProjectImages, isProjectImage, type ProjectFiles } from "../projectImage.js";
import { DESCRIPTION_LIMIT, useDescriptionImages, type ImageSource } from "./useDescriptionImages.js";
import Alert from "./Alert.js";
import CommentBody, { needsSource } from "./CommentBody.js";
import { BoldIcon, CodeBlockIcon, CodeIcon, HeadingIcon, EyeIcon, ImageFileIcon, ItalicIcon, LinkIcon, ListIcon, MarkdownIcon,
  OrderedListIcon, QuoteIcon, SendIcon, StrikeIcon, TextIcon, XIcon } from "./icons.js";
import { apiErrorMessage, btnPrimary, btnSecondary, inputCls } from "./ui.js";
import type { MarkdownEditorProps } from "./MarkdownEditor.js";
import { templateTokens } from "./templateHighlight.js";

interface Props {
  files: ProjectFiles;
  org: Organization;
  project: Project;
  initial?: string;
  onCancel?: () => void;
  onSave: (body: string) => Promise<void>;
}

const LIMIT = 30000;
const toolbar = "flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-slate-50/80 px-2 py-1 text-slate-600 dark:border-neutral-800 dark:bg-white/[0.025] dark:text-neutral-300";
const tool = "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors hover:bg-slate-200/80 aria-pressed:bg-indigo-100 aria-pressed:text-indigo-700 disabled:cursor-default disabled:opacity-50 dark:hover:bg-white/10 dark:aria-pressed:bg-indigo-500/20 dark:aria-pressed:text-indigo-200";

export default function CommentEditor({ files, org, project, initial = "", onCancel, onSave }: Props) {
  const [body, setBody] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const images = useDescriptionImages(files, org, project);
  const label = onCancel ? "Edit comment" : "Add a comment";
  const disabled = busy || body.trim() === "" || body.length > LIMIT || body.trim() === initial;

  async function submit() {
    if (disabled) return;
    setBusy(true);
    setError("");
    try {
      const savedBody = await images.upload(body.trim());
      await onSave(savedBody);
      await cleanupRemovedProjectImages(files, [initial], [savedBody]);
      images.clear();
      setBody("");
      setVersion(value => value + 1);
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }
  return <MarkdownEditor key={version} label={label} body={body} onChange={setBody} busy={busy} limit={LIMIT}
    autoFocus={!!onCancel} addImage={images.stage} resolve={images.resolve}
    onSubmit={submit} hint={onCancel ? "save" : "post"}>
    {error && <Alert variant="error">{error}</Alert>}
    {images.progress && <span role="status" className="text-xs text-slate-500 dark:text-neutral-400">{images.progress}</span>}
    {onCancel && <button type="button" className={btnSecondary} disabled={busy} onClick={() => { images.discard(); onCancel(); }}>Cancel</button>}
    <button type="button" className={btnPrimary} disabled={disabled} onClick={() => void submit()}>
      {!onCancel && <SendIcon aria-hidden="true" className="size-3.5" />}
      {onCancel ? (busy ? "Saving…" : "Save") : (busy ? "Posting…" : "Post comment")}
    </button>
  </MarkdownEditor>;
}

const projectImage: ImageSource = url => isProjectImage(url) ? url : null;
type InsertImages = (files: FileList, insert: (urls: string[]) => void) => boolean;

const sourceTools = [
  ["Heading", HeadingIcon, "## ", ""],
  ["Bold", BoldIcon, "**", "**"],
  ["Italic", ItalicIcon, "_", "_"],
  ["List", ListIcon, "- ", ""],
  ["Quote", QuoteIcon, "> ", ""],
  ["Inline code", CodeIcon, "`", "`"],
  ["Code block", CodeBlockIcon, "```\n", "\n```"],
  ["Link", LinkIcon, "[", "](https://)"],
] as const;
const sourceTool = "inline-flex h-7 cursor-pointer items-center justify-center rounded-md hover:bg-slate-200/80 aria-pressed:bg-indigo-100 aria-pressed:text-indigo-700 disabled:cursor-default disabled:opacity-50 dark:hover:bg-white/10 dark:aria-pressed:bg-indigo-500/20 dark:aria-pressed:text-indigo-200";

type SourceMarkdownProps = Omit<ComponentPropsWithoutRef<"textarea">, "onChange" | "value"> & {
  label: string; value: string; onChange: (value: string) => void;
  ref?: Ref<HTMLTextAreaElement> | undefined;
  highlight?: ReactNode;
  resolve?: ImageSource;
  embedded?: boolean;
  toolbarEnd?: ReactNode;
};

/** Source stays byte-for-byte editable, including template slots and prompt whitespace. */
function MarkdownSourceField({ label, value, onChange, rows = 4, className = "", disabled,
  ref, highlight, resolve, embedded, toolbarEnd, ...props }: SourceMarkdownProps) {
  const input = useRef<HTMLTextAreaElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState(false);
  useImperativeHandle(ref, () => input.current!, []);
  function sync() {
    if (overlay.current && input.current) overlay.current.scrollTop = input.current.scrollTop;
  }
  useLayoutEffect(sync, [value, highlight]);

  function format(before: string, after: string) {
    const area = input.current!;
    if (area.matches(":disabled")) return;
    const { selectionStart: start, selectionEnd: end } = area;
    const selected = value.slice(start, end);
    const block = !after || before.endsWith("\n");
    const prefix = (block && start && value[start - 1] !== "\n" ? "\n" : "") + before;
    const content = !after ? selected.replaceAll("\n", "\n" + before) : selected;
    const next = value.slice(0, start) + prefix + content + after + value.slice(end);
    if (area.maxLength >= 0 && next.length > area.maxLength) return;
    onChange(next);
    area.focus();
    requestAnimationFrame(() => area.setSelectionRange(start + prefix.length, start + prefix.length + content.length));
  }

  return <div role="group" aria-label={label} className={`min-w-0 text-sm font-normal ${className} ${embedded ? "" :
    "overflow-hidden rounded-lg border border-slate-300 bg-white text-slate-900 transition-colors focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/15 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"}`}>
    <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-slate-50/80 px-1.5 py-1 text-slate-600 dark:border-neutral-800 dark:bg-white/[0.025] dark:text-neutral-300">
      {sourceTools.map(([name, Icon, before, after]) => <button key={name} type="button" className={`${sourceTool} w-7`}
        disabled={disabled} title={name} aria-label={name} onMouseDown={e => e.preventDefault()} onClick={() => format(before, after)}>
        <Icon aria-hidden="true" className="size-3.5" />
      </button>)}
      {toolbarEnd ?? <button type="button" className={`${sourceTool} ml-auto gap-1.5 px-2 text-xs font-medium`}
        disabled={disabled} aria-pressed={preview} onClick={() => setPreview(!preview)}><EyeIcon aria-hidden="true" className="size-3.5" />Preview</button>}
    </div>
    <div className={embedded ? "grid @2xl:grid-cols-2" : ""}>
      <div className="relative min-w-0">
        <textarea {...props} ref={input} aria-label={label} rows={rows} disabled={disabled} value={value}
          className={`block max-h-96 min-h-20 w-full resize-y bg-transparent px-3 py-2 font-mono text-sm leading-6 outline-none placeholder:text-slate-400 dark:placeholder:text-neutral-500 ${highlight ? "text-transparent caret-slate-900 [scrollbar-gutter:stable] dark:caret-neutral-100" : ""}`}
          onScroll={sync} onChange={e => onChange(e.target.value)}
          onKeyDown={e => {
            if (!(e.metaKey || e.ctrlKey) || e.altKey || e.nativeEvent.isComposing) return;
            const key = e.key.toLowerCase();
            if (key === "b" || key === "i") {
              e.preventDefault();
              const marker = key === "b" ? "**" : "_";
              format(marker, marker);
            }
          }} />
        {highlight && <div ref={overlay} aria-hidden="true" className="code-highlight pointer-events-none absolute inset-0 select-none overflow-hidden whitespace-pre-wrap break-words px-3 py-2 font-mono text-sm leading-6 [scrollbar-gutter:stable]">
          {highlight}<span>{"\u200b"}</span>
        </div>}
      </div>
      {(embedded || preview) && <div className={`max-h-96 min-w-0 overflow-y-auto border-t border-slate-200 px-3 py-2 dark:border-neutral-800 ${embedded ? "@2xl:border-t-0 @2xl:border-l" : ""}`}>
        <div className="mb-1 text-xs font-medium text-slate-500 dark:text-neutral-400">{value ? "Preview" : "Nothing to preview"}</div>
        <CommentBody text={value} resolve={resolve} />
      </div>}
    </div>
  </div>;
}


type MarkdownProps = MarkdownEditorProps & { busy: boolean };

function ImagePicker({ insert }: { insert: (files: FileList) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  return <>
    <input hidden type="file" multiple ref={picker} accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
      onChange={e => {
        if (e.target.files?.length) insert(e.target.files);
        e.target.value = "";
      }} />
    <button type="button" className={`${tool} w-8`} title="Insert image" aria-label="Insert image"
      onMouseDown={e => e.preventDefault()} onClick={() => picker.current?.click()}>
      <ImageFileIcon aria-hidden="true" className="size-4" />
    </button>
  </>;
}

export function MarkdownEditor({ label, body, onChange, addImage, resolve = projectImage, busy, autoFocus = false, highlight, expressionCursor,
  limit = DESCRIPTION_LIMIT, onSubmit, hint = "save", placeholder = "Write Markdown…", children }: MarkdownProps) {
  // Dynamic link destinations and image attributes aren't editable as inline text in ProseMirror.
  const requiresSource = () => needsSource(body, resolve) ||
    (expressionCursor !== undefined && /(?:\]\([^)\n]*|!\[[^\]\n]*)\{\{/.test(body));
  const [source, setSource] = useState(requiresSource);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const sourceOnly = source && requiresSource();
  const disabled = busy || uploading;
  const canInsertImages = addImage !== undefined;
  const showFooter = children !== undefined || onSubmit !== undefined || canInsertImages || body.length >= limit - 1000;

  const insertImages: InsertImages = (files, insert) => {
    if (!addImage) return false;
    const images = Array.from(files).filter(file => file.type.startsWith("image/"));
    if (!images.length) return false;
    if (disabled) return true;
    setError("");
    setUploading(true);
    void (async () => {
      const urls: string[] = [];
      try {
        for (const file of images) urls.push(await addImage(file));
      } catch (err) { setError(apiErrorMessage(err)); }
      finally { setUploading(false); }
      if (urls.length) insert(urls);
    })();
    return true;
  };

  function insertMarkdown(files: FileList) {
    const area = input.current;
    if (!area) return false;
    const { selectionStart, selectionEnd } = area;
    return insertImages(files, urls => {
      area.setRangeText(urls.map(url => `![Image](${url})`).join("\n"), selectionStart, selectionEnd, "end");
      onChange(area.value);
      requestAnimationFrame(() => area.focus());
    });
  }

  return <div role="group" aria-label={label} className="@container rounded-xl border border-slate-300 bg-white shadow-xs transition-colors focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/15 dark:border-neutral-700 dark:bg-neutral-900 dark:focus-within:border-indigo-400"
    onKeyDownCapture={event => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !event.nativeEvent.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        if (!disabled && onSubmit) onSubmit();
      }
    }}
    onDragOver={e => { if (canInsertImages && e.dataTransfer.types.includes("Files")) e.preventDefault(); }}>
    <fieldset disabled={disabled} className="min-w-0 overflow-hidden rounded-t-xl">
      {source ? <MarkdownSourceField embedded ref={input} label={`${label} in Markdown`} value={body} onChange={onChange} highlight={highlight}
        autoFocus rows={Math.min(14, Math.max(4, body.split("\n").length))} resolve={resolve}
        placeholder={canInsertImages ? "Write Markdown or paste an image…" : "Write Markdown…"}
        onPaste={e => { if (insertMarkdown(e.clipboardData.files)) e.preventDefault(); }}
        onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); insertMarkdown(e.dataTransfer.files); } }}
        toolbarEnd={<>
          {canInsertImages && <ImagePicker insert={insertMarkdown} />}
          <button type="button" className={`${tool} ml-auto px-2`} disabled={sourceOnly} onClick={() => setSource(false)}>
            <TextIcon aria-hidden="true" className="size-4" />Rich text
          </button>
          {sourceOnly && <p className="w-full px-1 text-xs text-slate-500 dark:text-neutral-400">Edit tables, task lists, external image syntax and HTML in Markdown mode.</p>}
        </>} /> : <RichEditor label={label} value={body} busy={disabled} editing={autoFocus} insertImages={insertImages}
        expressionCursor={expressionCursor} expression={highlight != null}
        canInsertImages={canInsertImages} resolve={resolve} onChange={onChange} onSource={() => setSource(true)} />}
    </fieldset>
    {error && <div className="px-3 py-2"><Alert variant="error">{error}</Alert></div>}
    {showFooter && <fieldset disabled={disabled} className="flex min-w-0 flex-wrap items-center justify-end gap-2 px-2 pb-2">
      {(uploading || canInsertImages) && <span className="mr-auto pl-1 text-xs text-slate-500 dark:text-neutral-400">
        {uploading ? "Uploading image…" : "Paste or drop images"}
      </span>}
      {body.length >= limit - 1000 && <span role="status" className={`text-xs tabular-nums ${body.length > limit ? "text-red-600 dark:text-red-400" : "text-slate-500 dark:text-neutral-400"}`}>{body.length} / {limit}</span>}
      {onSubmit && <span className="hidden pl-1 text-xs text-slate-500 @lg:inline dark:text-neutral-400">
        {navigator.platform.includes("Mac") ? "⌘" : "Ctrl"} + Enter to {hint}
      </span>}
      {children}
    </fieldset>}
  </div>;
}

const extensions = (resolve: ImageSource) => [
  StarterKit.configure({ paragraph: false, underline: false, link: { openOnClick: false, defaultProtocol: "https" } }),
  Paragraph.extend({
    // Tiptap unwraps a standalone image as a block. Our images are inline, even in an image-only comment.
    parseMarkdown(token, helpers) {
      if (token.tokens?.length === 1 && token.tokens[0]?.type === "image") {
        return helpers.createNode("paragraph", undefined, helpers.parseInline(token.tokens));
      }
      return this.parent!(token, helpers);
    },
  }),
  Image.extend({
    parseHTML() {
      return [{ tag: "img[src]", getAttrs: element => resolve(element.getAttribute("src") ?? "") ? {} : false }];
    },
    renderHTML({ HTMLAttributes }) {
      const src = resolve(HTMLAttributes.src);
      return src ? ["img", { ...HTMLAttributes, src }] : ["span", {}, "External image"];
    },
    addInputRules: () => [],
  }).configure({ inline: true }),
  Markdown.configure({ markedOptions: { breaks: true } }),
];

function decorateExpressions({ doc }: EditorState) {
  const spans: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    const text = node.textBetween(0, node.content.size, "", "\n");
    let from = pos + 1;
    for (const token of templateTokens(text)) {
      const to = from + token.text.length;
      if (token.className) spans.push(Decoration.inline(from, to, { class: token.className }));
      from = to;
    }
    return false;
  });
  return DecorationSet.create(doc, spans);
}

/** Let Markdown parse the prose, but never interpret JS operators or property names as formatting. */
function parsePrompt(editor: Editor, value: string) {
  const slots: string[] = [];
  let marker = "\uE000";
  while (value.includes(marker)) marker += "\uE000";
  const protectedText = value.replace(/\{\{[\s\S]*?\}\}/g, slot => `${marker}${slots.push(slot) - 1}\uE001`);
  const doc = editor.markdown!.parse(protectedText);
  const pattern = new RegExp(`${marker}(\\d+)\uE001`, "g");
  function restore(node: JSONContent) {
    if (node.text) node.text = node.text.replace(pattern, (_, index) => slots[Number(index)]!);
    node.content?.forEach(restore);
  }
  restore(doc);
  return doc;
}

/** Markdown escapes brackets, underscores, backslashes and HTML entities. JS slots need the literal text. */
function serializePrompt(editor: Editor, markdown: string) {
  const raw = editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n", "\n");
  const slots = raw.match(/\{\{[\s\S]*?\}\}/g) ?? [];
  let i = 0;
  return markdown.replace(/\{\{[\s\S]*?\}\}/g, slot => slots[i++] ?? slot);
}

function RichEditor({ value, label, busy, editing, onChange, onSource, insertImages, canInsertImages, resolve, expression, expressionCursor }: {
  expression: boolean; expressionCursor: MarkdownProps["expressionCursor"];
  insertImages: InsertImages; canInsertImages: boolean; resolve: ImageSource;
  value: string; label: string; busy: boolean; editing: boolean; onChange: (body: string) => void; onSource: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const lastValue = useRef(expressionCursor && value.includes("{{") ? undefined : value);
  const editorExtensions = useMemo(() => extensions(resolve), [resolve]);
  const editor = useEditor({
    extensions: editorExtensions, content: lastValue.current ?? "", contentType: "markdown", autofocus: editing ? "end" : false,
    shouldRerenderOnTransaction: true,
    editorProps: { decorations: expression ? decorateExpressions : () => null, attributes: {
      role: "textbox", "aria-label": label, "aria-multiline": "true",
      class: `comment-body max-h-96 min-h-24 overflow-y-auto px-3 py-2.5 outline-none${expression ? " code-highlight" : ""}`,
    } },
    onUpdate: ({ editor }) => {
      let markdown = editor.isEmpty ? "" : editor.getMarkdown();
      if (expressionCursor && markdown.includes("{{")) markdown = serializePrompt(editor, markdown);
      lastValue.current = markdown;
      onChange(markdown);
    },
  });
  useEffect(() => { editor.setEditable(!busy, false); }, [busy, editor]);
  useLayoutEffect(() => {
    if (!editor || value === lastValue.current) return;
    lastValue.current = value;
    if (expressionCursor && value.includes("{{")) {
      editor.chain().setMeta("addToHistory", false).setContent(parsePrompt(editor, value), { emitUpdate: false }).run();
    } else editor.commands.setContent(value, { contentType: "markdown", emitUpdate: false });
  }, [editor, value, expressionCursor]);

  useImperativeHandle(expressionCursor, () => () => {
    const { selection } = editor.state;
    const { $from, from, to } = selection;
    if (!$from.parent.isTextblock) return;
    const line = $from.parent.textBetween(0, $from.parent.content.size, "", "\n");
    return {
      before: line.slice(0, $from.parentOffset), after: line.slice($from.parentOffset),
      element: editor.view.dom, coords: () => editor.view.coordsAtPos(from),
      replace(left, right, text, caret) {
        const tr = editor.state.tr.insertText(text, from - left, to + right);
        tr.setSelection(TextSelection.create(tr.doc, from - left + caret));
        editor.view.dispatch(tr.scrollIntoView());
        editor.view.focus();
      },
    };
  }, [editor]);

  function insertAtSelection(files: FileList, position?: number) {
    const { from, to } = editor.state.selection;
    return insertImages(files, urls => {
      if (editor.isDestroyed) return;
      editor.commands.insertContentAt(position ?? { from, to }, urls.map(src => ({ type: "image", attrs: { src, alt: "Image" } })));
      editor.commands.focus();
    });
  }

  function saveLink() {
    const href = url?.trim();
    if (!href) return;
    const chain = editor.chain().focus();
    if (editor.state.selection.empty && !editor.isActive("link")) {
      chain.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    } else chain.extendMarkRange("link").setLink({ href }).run();
    setUrl(null);
  }

  const buttons = [
    { name: "bold", label: "Bold", icon: BoldIcon, run: () => editor.chain().focus().toggleBold().run() },
    { name: "italic", label: "Italic", icon: ItalicIcon, run: () => editor.chain().focus().toggleItalic().run() },
    { name: "strike", label: "Strikethrough", icon: StrikeIcon, run: () => editor.chain().focus().toggleStrike().run() },
    { name: "heading", label: "Heading", icon: HeadingIcon, run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { name: "bulletList", label: "Bullet list", icon: ListIcon, run: () => editor.chain().focus().toggleBulletList().run() },
    { name: "orderedList", label: "Numbered list", icon: OrderedListIcon, run: () => editor.chain().focus().toggleOrderedList().run() },
    { name: "blockquote", label: "Quote", icon: QuoteIcon, run: () => editor.chain().focus().toggleBlockquote().run() },
    { name: "code", label: "Inline code", icon: CodeIcon, run: () => editor.chain().focus().toggleCode().run() },
    { name: "codeBlock", label: "Code block", icon: CodeBlockIcon, run: () => editor.chain().focus().toggleCodeBlock().run() },
    { name: "link", label: "Link", icon: LinkIcon, run: () => setUrl(editor.getAttributes("link").href ?? "") },
  ];
  return <>
    <div role="group" aria-label={`Format ${label}`} className={toolbar}>
      {buttons.map(({ name, label, icon: Icon, run }) => <button key={name} type="button" title={label} aria-label={label}
        aria-pressed={editor.isActive(name)} className={`${tool} w-8 ${name === "bulletList" || name === "code" ? "@lg:ml-2" : ""}`}
        onMouseDown={event => event.preventDefault()} onClick={run}>
        <Icon aria-hidden="true" className="size-4" />
      </button>)}
      {canInsertImages && <ImagePicker insert={insertAtSelection} />}
      <button type="button" aria-label="Markdown" className={`${tool} ml-auto px-2`} onClick={onSource} title="Edit Markdown source">
        <MarkdownIcon aria-hidden="true" className="size-4" /><span className="hidden @sm:inline">Markdown</span>
      </button>
    </div>
    {url !== null && <form className="flex flex-wrap items-center gap-2 px-2 pt-2"
      onSubmit={event => { event.preventDefault(); saveLink(); }} onKeyDown={event => {
        if (event.key === "Escape") { event.stopPropagation(); setUrl(null); editor.commands.focus(); }
      }}>
      <input autoFocus aria-label="Link URL" placeholder="https://…" className={`${inputCls} min-w-32 flex-1`}
        type="url" required pattern="https?://.+" title="Enter an http or https URL" value={url} onChange={event => setUrl(event.target.value)} />
      <button type="submit" className={btnSecondary}>Apply</button>
      {editor.isActive("link") && <button type="button" className={btnSecondary}
        onClick={() => { editor.chain().focus().extendMarkRange("link").unsetLink().run(); setUrl(null); }}>Remove</button>}
      <button type="button" className={`${tool} w-8`} aria-label="Cancel link" onClick={() => { setUrl(null); editor.commands.focus(); }}>
        <XIcon aria-hidden="true" className="size-4" />
      </button>
    </form>}
    <div className="relative">
      {editor.isEmpty && !editor.isFocused && <span aria-hidden="true" className="pointer-events-none absolute top-2.5 inset-x-3 text-sm leading-6 text-slate-500 dark:text-neutral-400">Write here or paste an image…</span>}
      <EditorContent editor={editor} onPasteCapture={event => {
        if (!insertAtSelection(event.clipboardData.files)) return;
        event.preventDefault();
        event.stopPropagation();
      }} onDropCapture={event => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        event.stopPropagation();
        const target = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
        insertAtSelection(event.dataTransfer.files, target?.pos);
      }} />
    </div>
  </>;
}
