import { lazy, Suspense, type ReactNode, type Ref } from "react";
import type { ExpressionCursor } from "./ExpressionSuggestions.js";
import type { ImageSource } from "./useDescriptionImages.js";

export interface MarkdownEditorProps {
  label: string;
  body: string;
  onChange: (value: string) => void;
  addImage?: ((file: File) => string | Promise<string>) | undefined;
  resolve?: ImageSource | undefined;
  busy?: boolean | undefined;
  autoFocus?: boolean | undefined;
  limit?: number | undefined;
  onSubmit?: (() => void) | undefined;
  hint?: string | undefined;
  placeholder?: string | undefined;
  children?: ReactNode | undefined;
  /** Pipeline fields only: preserve template syntax and expose the rich editor's caret. */
  expressionCursor?: Ref<() => ExpressionCursor | undefined> | undefined;
  highlight?: ReactNode;
}

const LoadedMarkdownEditor = lazy(async () => ({
  default: (await import("./CommentEditor.js")).MarkdownEditor,
}));

/** The shared rich Markdown editor used everywhere in the app. */
export default function MarkdownEditor(props: MarkdownEditorProps) {
  return <Suspense fallback={<div className="min-h-24 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-500 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-400">
    Loading Markdown editor…
  </div>}>
    <LoadedMarkdownEditor {...props} busy={props.busy ?? false} />
  </Suspense>;
}
