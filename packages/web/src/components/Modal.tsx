import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { XIcon } from "./icons.js";

/** Open modals in mount order; Escape closes only the topmost dialog. */
const openModals: symbol[] = [];

interface Props {
  title: string;
  /** Muted line under the title. */
  description?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
  /** Right-aligned action row; renders above a hairline separator. */
  footer?: ReactNode;
  /** Keep actions visible while scrolling a long review. */
  stickyFooter?: boolean;
  /** Tailwind max-width class for the card. */
  width?: string;
}

/**
 * Base modal dialog: dimmed+blurred backdrop, pop-in card, Escape and
 * backdrop-click to close, portaled to <body>. Closes on mousedown so a
 * drag started inside the dialog doesn't dismiss it.
 */
export default function Modal({ title, description, onClose, children, footer, stickyFooter, width = "max-w-md" }: Props) {
  const titleId = useId();
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const modal = Symbol("modal");
    openModals.push(modal);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && openModals[openModals.length - 1] === modal) closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const index = openModals.lastIndexOf(modal);
      if (index !== -1) openModals.splice(index, 1);
    };
  }, []);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px] animate-[fade_150ms_ease-out] dark:bg-black/70"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative max-h-[calc(100dvh-2rem)] w-full overflow-y-auto ${width} rounded-xl bg-white dark:bg-neutral-900 shadow-2xl animate-[modal-pop_180ms_ease-out] ${stickyFooter ? "scroll-pb-28 overscroll-contain" : ""}`}
      >
        <div className="flex items-start justify-between px-6 pt-5">
          <h2 id={titleId} className="text-base font-semibold text-slate-900 dark:text-neutral-100">
            {title}
          </h2>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="-mr-2 -mt-1 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 dark:text-neutral-500 transition-colors hover:bg-slate-100 dark:hover:bg-neutral-800 hover:text-slate-600 dark:hover:text-neutral-300"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>
        {description !== undefined && <div className="px-6 pt-1.5 text-sm text-slate-500 dark:text-neutral-400">{description}</div>}
        {children !== undefined && <div className="px-6 py-4">{children}</div>}
        {footer !== undefined && (
          <div className={`flex justify-end gap-2 border-t border-slate-100 dark:border-neutral-800 px-6 ${
            stickyFooter ? "bottom-0 bg-white py-3 dark:bg-neutral-900 [@media(min-height:28rem)]:sticky" : "py-4"
          }`}>{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}
