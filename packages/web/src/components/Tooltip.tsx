import { autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/dom";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Hover/focus tooltip portaled above modals so scrolling lists never clip it. */
export default function Tooltip({ title, description, children, className }: {
  title: string;
  description?: string | undefined;
  children: ReactNode;
  className?: string | undefined;
}) {
  const trigger = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = trigger.current;
    const popup = tip.current;
    if (anchor === null || popup === null) return;
    const stop = autoUpdate(anchor, popup, () => {
      void computePosition(anchor, popup, {
        strategy: "fixed",
        placement: "bottom",
        middleware: [offset(8), flip({ padding: 10 }), shift({ padding: 10 })],
      }).then(({ x, y }) => {
        if (tip.current !== popup) return;
        Object.assign(popup.style, { left: `${x}px`, top: `${y}px`, visibility: "visible" });
      });
    });
    return stop;
  }, [open]);

  return <>
    <span ref={trigger} className={className ?? "inline-flex"} aria-describedby={open ? id : undefined}
      onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
      onFocusCapture={() => setOpen(true)}
      onBlurCapture={e => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}>
      {children}
    </span>
    {open && createPortal(
      <div ref={tip} id={id} role="tooltip" style={{ visibility: "hidden" }}
        className="pointer-events-none fixed left-0 top-0 z-[80] w-64 max-w-[calc(100vw-1.25rem)] rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white shadow-xl dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100">
        <span className="block font-medium leading-4">{title}</span>
        {description !== undefined && description !== "" && <span className="mt-0.5 block text-[11px] leading-4 text-slate-300 dark:text-neutral-400">{description}</span>}
      </div>,
      document.body,
    )}
  </>;
}
