import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

export interface PopoverPosition {
  left: number;
  top?: number | undefined;
  bottom?: number | undefined;
}

interface Props {
  open: boolean;
  position: PopoverPosition | null;
  anchorRef: RefObject<HTMLElement | null>;
  panelRef: RefObject<HTMLDivElement | null>;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}

/** Reusable anchored popover: portal positioning, outside click/Escape handling and enter animation. */
export default function Popover({ open, position, anchorRef, panelRef, onClose, children, className = "" }: Props) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (anchorRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && panelRef.current?.contains(e.target)) return;
      closeRef.current();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onScroll);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, anchorRef, panelRef]);
  if (!open || position === null) return null;
  return createPortal(
    <div ref={panelRef}
      style={{ left: position.left, ...(position.top !== undefined ? { top: position.top } : { bottom: position.bottom }) }}
      className={`fixed z-[80] max-h-[80vh] overflow-auto rounded-xl border border-slate-200 bg-white p-2.5 shadow-[0_10px_30px_-10px_rgba(15,23,42,0.22)] ring-1 ring-black/5 animate-[popover-in_160ms_ease-out] motion-reduce:animate-none dark:border-neutral-700 dark:bg-neutral-900 dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.6)] dark:ring-white/5 ${className}`}>
      {children}
    </div>,
    document.body,
  );
}
