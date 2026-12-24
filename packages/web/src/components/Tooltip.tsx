import { autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/dom";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const surface = "pointer-events-none fixed left-0 top-0 z-[100] max-w-72 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1.5 text-xs leading-4 text-slate-700 shadow-[0_8px_24px_-8px_rgba(15,23,42,0.28)] ring-1 ring-black/5 animate-[tooltip-in_140ms_ease-out] motion-reduce:animate-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100 dark:shadow-[0_12px_28px_-8px_rgba(0,0,0,0.55)] dark:ring-white/10";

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
        placement: "top",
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
      <div ref={tip} id={id} role="tooltip" style={{ visibility: "hidden" }} className={`${surface} font-medium`}>
        <span className="block">{title}</span>
        {description !== undefined && description !== "" && <span className="mt-0.5 block font-normal text-slate-500 dark:text-neutral-400">{description}</span>}
      </div>,
      document.body,
    )}
  </>;
}

/** Global tooltip layer: upgrades every native `title` attribute to the shared animated tooltip. */
export function TooltipLayer() {
  const [tip, setTip] = useState<{ text: string; anchor: Element } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<Element | null>(null);
  const showTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    function findTitle(target: EventTarget | null): HTMLElement | null {
      return target instanceof Element ? target.closest<HTMLElement>("[title]") : null;
    }
    function hide() {
      if (showTimer.current !== undefined) { window.clearTimeout(showTimer.current); showTimer.current = undefined; }
      anchorRef.current = null;
      setTip(null);
    }
    function show(element: HTMLElement) {
      const text = element.getAttribute("title")?.trim();
      if (!text) return;
      element.removeAttribute("title");
      anchorRef.current = element;
      setTip({ text, anchor: element });
    }
    function onOver(event: MouseEvent) {
      const element = findTitle(event.target);
      if (!element || element === anchorRef.current) return;
      if (showTimer.current !== undefined) window.clearTimeout(showTimer.current);
      showTimer.current = window.setTimeout(() => show(element), 180);
    }
    function onOut(event: MouseEvent) {
      const from = event.target instanceof Element ? event.target.closest("[title], [data-flowistry-title]") : null;
      const to = event.relatedTarget instanceof Element ? event.relatedTarget.closest("[title], [data-flowistry-title]") : null;
      if (from && from !== to) hide();
      else if (!from && anchorRef.current !== null && !(event.relatedTarget instanceof Node && anchorRef.current.contains(event.relatedTarget))) hide();
    }
    function onFocus(event: FocusEvent) {
      const element = findTitle(event.target);
      if (element) show(element);
    }
    function onBlur(event: FocusEvent) {
      if (event.target instanceof Element && event.target.closest("[data-flowistry-title]")) hide();
    }
    function onDown() { hide(); }
    document.addEventListener("mouseover", onOver);
    document.addEventListener("mouseout", onOut);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      if (showTimer.current !== undefined) window.clearTimeout(showTimer.current);
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("mouseout", onOut);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onBlur);
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, []);

  useEffect(() => {
    if (!tip) return;
    tip.anchor.setAttribute("data-flowistry-title", tip.text);
    return () => { tip.anchor.removeAttribute("data-flowistry-title"); };
  }, [tip]);

  useLayoutEffect(() => {
    if (!tip || !panel.current) return;
    const anchor = tip.anchor;
    if (!anchor.isConnected) { setTip(null); return; }
    const stop = autoUpdate(anchor, panel.current, () => {
      const popup = panel.current;
      if (!popup) return;
      void computePosition(anchor, popup, {
        strategy: "fixed",
        placement: "top",
        middleware: [offset(8), flip({ padding: 10 }), shift({ padding: 10 })],
      }).then(({ x, y }) => {
        if (panel.current !== popup) return;
        Object.assign(popup.style, { left: `${x}px`, top: `${y}px`, visibility: "visible" });
      });
    });
    return stop;
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div ref={panel} role="tooltip" style={{ visibility: "hidden" }} className={`${surface} whitespace-pre-line font-medium`}>
      {tip.text}
    </div>,
    document.body,
  );
}
