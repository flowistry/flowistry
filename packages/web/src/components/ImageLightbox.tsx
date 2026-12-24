import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronRightIcon, ExpandIcon, ImageFileIcon, MinusIcon, PlusIcon, XIcon } from "./icons.js";

export interface ViewerImage {
  src: string;
  alt?: string | undefined;
  title?: string | undefined;
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 4;
const ZOOM_STEP = 0.25;
const clampScale = (value: number) => Math.round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, value)) * 100) / 100;

/**
 * Fullscreen image viewer: zoom with buttons, wheel, double-click or +/-; drag to pan while zoomed;
 * arrow keys flip through a gallery. Escape closes only the viewer, even when it sits above a modal.
 */
export default function ImageLightbox({ images, initialIndex = 0, onClose }: {
  images: readonly ViewerImage[];
  initialIndex?: number;
  onClose: () => void;
}) {
  const list = images.length > 0 ? images : [{ src: "", alt: "" }];
  const [index, setIndex] = useState(() => Math.min(Math.max(initialIndex, 0), list.length - 1));
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  const scaleRef = useRef(1);
  const offsetRef = useRef({ x: 0, y: 0 });
  const indexRef = useRef(index);
  const countRef = useRef(list.length);
  const dragRef = useRef<{ pointerId: number; x: number; y: number; originX: number; originY: number } | null>(null);
  const suppressClick = useRef(false);
  indexRef.current = index;
  countRef.current = list.length;
  const current = list[index]!;

  useEffect(() => { close.current = onClose; }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus({ preventScroll: true });
    };
  }, []);

  function clampOffset(nextScale: number, x: number, y: number) {
    const image = imageRef.current;
    const stage = stageRef.current;
    if (image === null || stage === null || image.offsetWidth === 0 || image.offsetHeight === 0) return { x, y };
    const width = image.offsetWidth * nextScale;
    const height = image.offsetHeight * nextScale;
    const maxX = Math.max(0, (width - stage.clientWidth) / 2);
    const maxY = Math.max(0, (height - stage.clientHeight) / 2);
    return { x: Math.max(-maxX, Math.min(maxX, x)), y: Math.max(-maxY, Math.min(maxY, y)) };
  }

  function setView(nextScale: number, nextOffset: { x: number; y: number }) {
    scaleRef.current = nextScale;
    offsetRef.current = nextOffset;
    setScale(nextScale);
    setOffset(nextOffset);
  }

  function zoomTo(target: number, clientX?: number, clientY?: number) {
    const from = scaleRef.current;
    const next = clampScale(target);
    if (next === from) return;
    const previous = offsetRef.current;
    let x = previous.x;
    let y = previous.y;
    if (clientX !== undefined && clientY !== undefined && stageRef.current !== null) {
      const rect = stageRef.current.getBoundingClientRect();
      const cx = clientX - (rect.left + rect.width / 2);
      const cy = clientY - (rect.top + rect.height / 2);
      const factor = next / from;
      x = cx - (cx - previous.x) * factor;
      y = cy - (cy - previous.y) * factor;
    }
    setView(next, clampOffset(next, x, y));
  }

  function resetView() {
    setView(1, { x: 0, y: 0 });
  }

  function showIndex(next: number) {
    if (countRef.current < 2) return;
    const clamped = (next + countRef.current) % countRef.current;
    indexRef.current = clamped;
    setIndex(clamped);
    setLoading(true);
    setFailed(false);
    dragRef.current = null;
    setDragging(false);
    resetView();
  }

  useEffect(() => {
    const stage = stageRef.current;
    if (stage === null) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const direction = event.deltaY < 0 ? 1 : -1;
      zoomTo(scaleRef.current + direction * ZOOM_STEP, event.clientX, event.clientY);
    }
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key === "Tab") {
        const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])");
        if (focusable === undefined || focusable.length === 0) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        event.stopPropagation();
        zoomTo(scaleRef.current + ZOOM_STEP);
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        event.stopPropagation();
        zoomTo(scaleRef.current - ZOOM_STEP);
      } else if (event.key === "0") {
        event.preventDefault();
        event.stopPropagation();
        resetView();
      } else if (event.key === "ArrowLeft" && countRef.current > 1) {
        event.preventDefault();
        event.stopPropagation();
        showIndex(indexRef.current - 1);
      } else if (event.key === "ArrowRight" && countRef.current > 1) {
        event.preventDefault();
        event.stopPropagation();
        showIndex(indexRef.current + 1);
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || scaleRef.current <= 1 || !(event.target instanceof HTMLImageElement)) return;
    event.preventDefault();
    suppressClick.current = true;
    dragRef.current = {
      pointerId: event.pointerId, x: event.clientX, y: event.clientY,
      originX: offsetRef.current.x, originY: offsetRef.current.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    setView(scaleRef.current, clampOffset(scaleRef.current, drag.originX + dx, drag.originY + dy));
  }

  function onPointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* capture already released */ }
    window.setTimeout(() => { suppressClick.current = false; }, 0);
  }

  function onStageClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    if (suppressClick.current) { suppressClick.current = false; return; }
    close.current();
  }

  function onDoubleClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.target instanceof Element && event.target.closest("button") !== null) return;
    if (scaleRef.current > 1) resetView();
    else zoomTo(2, event.clientX, event.clientY);
  }

  const title = current.title ?? current.alt ?? "";
  return createPortal(
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Image viewer"
      className="fixed inset-0 z-[120] flex flex-col overflow-hidden bg-slate-950/90 text-white backdrop-blur-sm animate-[fade_150ms_ease-out] motion-reduce:animate-none">
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2 text-white/90">
          <ImageFileIcon aria-hidden="true" className="size-4 shrink-0 opacity-70" />
          <p className="truncate text-sm font-medium">{title || "Image"}</p>
          {list.length > 1 && <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[11px] tabular-nums text-white/75">
            {index + 1} / {list.length}
          </span>}
        </div>
        <button ref={closeRef} type="button" aria-label="Close image viewer" title="Close (Esc)" onClick={() => close.current()}
          className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
          <XIcon aria-hidden="true" className="size-5" />
        </button>
      </div>
      <div ref={stageRef} onClick={onStageClick} onDoubleClick={onDoubleClick}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
        className="relative flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden p-4 sm:p-8">
        {list.length > 1 && <>
          <button type="button" aria-label="Previous image" title="Previous image (←)" onClick={() => showIndex(indexRef.current - 1)}
            className="absolute left-3 top-1/2 z-10 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-white/10 bg-slate-900/60 text-white backdrop-blur-md transition-colors hover:bg-slate-900/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:left-4">
            <ChevronRightIcon aria-hidden="true" className="size-5 rotate-180" />
          </button>
          <button type="button" aria-label="Next image" title="Next image (→)" onClick={() => showIndex(indexRef.current + 1)}
            className="absolute right-3 top-1/2 z-10 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-white/10 bg-slate-900/60 text-white backdrop-blur-md transition-colors hover:bg-slate-900/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:right-4">
            <ChevronRightIcon aria-hidden="true" className="size-5" />
          </button>
        </>}
        {loading && !failed && <span aria-label="Loading image" className="pointer-events-none absolute size-8 animate-spin rounded-full border-2 border-white/25 border-t-white/90 motion-reduce:animate-none" />}
        {failed
          ? <div className="flex flex-col items-center gap-2 text-center text-sm text-white/70">
              <ImageFileIcon aria-hidden="true" className="size-10 opacity-50" />
              <p>Could not load this image.</p>
            </div>
          : <img ref={imageRef} key={current.src} src={current.src} alt={current.alt ?? ""} draggable={false}
              onLoad={() => setLoading(false)} onError={() => { setLoading(false); setFailed(true); }}
              style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})` }}
              className={`max-h-full max-w-full select-none rounded-lg object-contain shadow-2xl will-change-transform ${
                dragging ? "cursor-grabbing" : scale > 1 ? "cursor-grab" : "cursor-zoom-in"
              } ${dragging ? "" : "transition-transform duration-150 ease-out"} ${loading ? "opacity-0" : "opacity-100"}`} />}
      </div>
      <div className="flex shrink-0 justify-center px-4 pb-4 sm:pb-6">
        <div className="flex items-center gap-0.5 rounded-full border border-white/10 bg-slate-900/80 p-1 text-white shadow-2xl backdrop-blur-md">
          <button type="button" aria-label="Zoom out" title="Zoom out (−)" disabled={scale <= MIN_SCALE}
            onClick={() => zoomTo(scaleRef.current - ZOOM_STEP)}
            className="grid size-9 cursor-pointer place-items-center rounded-full transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-default disabled:opacity-35">
            <MinusIcon aria-hidden="true" className="size-4" />
          </button>
          <button type="button" title="Reset zoom (0)" aria-label={`Zoom ${Math.round(scale * 100)} percent, reset zoom`} onClick={resetView}
            className="min-w-16 cursor-pointer rounded-full px-2 py-1.5 text-center text-xs font-medium tabular-nums transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
            {Math.round(scale * 100)}%
          </button>
          <button type="button" aria-label="Zoom in" title="Zoom in (+)" disabled={scale >= MAX_SCALE}
            onClick={() => zoomTo(scaleRef.current + ZOOM_STEP)}
            className="grid size-9 cursor-pointer place-items-center rounded-full transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-default disabled:opacity-35">
            <PlusIcon aria-hidden="true" className="size-4" />
          </button>
          <span aria-hidden="true" className="mx-1 h-5 w-px bg-white/10" />
          <button type="button" aria-label="Fit to screen" title="Fit to screen" onClick={resetView}
            className="grid size-9 cursor-pointer place-items-center rounded-full transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
            <ExpandIcon aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Image preview that opens the fullscreen viewer; hover shows a rounded accent outline. */
export function ZoomableImage({ src, alt = "", title, className = "", imgClassName = "" }: {
  src: string;
  alt?: string | undefined;
  title?: string | undefined;
  className?: string | undefined;
  imgClassName?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-label={alt !== "" ? `Open image: ${alt}` : "Open image"}
      onClick={event => { event.preventDefault(); event.stopPropagation(); setOpen(true); }}
      className={`group relative inline-flex max-w-full cursor-zoom-in items-center justify-center overflow-hidden rounded-xl align-middle bg-slate-100 outline-none ring-offset-2 ring-offset-white transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:bg-neutral-900 dark:ring-offset-neutral-900 ${className}`}>
      <img src={src} alt={alt} draggable={false} className={`block max-w-full ${imgClassName}`} />
      <span aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] ring-2 ring-transparent ring-inset transition-[box-shadow] duration-200 ease-out group-hover:ring-indigo-400/80 dark:group-hover:ring-indigo-400/70" />
    </button>
    {open && <ImageLightbox images={[{ src, alt, title }]} onClose={() => setOpen(false)} />}
  </>;
}
