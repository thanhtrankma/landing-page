"use client";

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { photoStyle, splitPhoto, type PhotoPos } from "@/lib/invites/types";

// Drag a photo inside its cropping frame to choose which part stays in view (its object-position).
// Mouse: drag straight away, double-click to re-centre. Touch: the first tap selects the photo (so the page can
// still scroll over photos), then drag; tapping elsewhere ends it.

const clamp = (n: number) => Math.min(100, Math.max(0, n));
const CENTRE: PhotoPos = { x: 50, y: 50 };

type Drag = { id: number; x0: number; y0: number; start: PhotoPos; kx: number; ky: number; last: PhotoPos | null };

/**
 * `value` is the photo string (URL, optionally with "#p=x,y"). Without `onChange` the photo is shown as saved
 * and nothing is draggable. Spread `frame` on the cropping element (it must contain the <img>) and `img` on the image.
 */
export function usePhotoDrag(value: string, onChange?: (pos: PhotoPos | null) => void) {
  const { src, pos: saved } = splitPhoto(value);
  const [live, setLive] = useState<PhotoPos | null>(null);
  const [armed, setArmed] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const pointer = useRef("mouse");
  const swallow = useRef(false);

  // A touch selection ends when the next touch lands outside this photo.
  useEffect(() => {
    if (!armed) return;
    const off = (e: globalThis.PointerEvent) => {
      if (!frameRef.current?.contains(e.target as Node)) setArmed(false);
    };
    document.addEventListener("pointerdown", off, true);
    return () => document.removeEventListener("pointerdown", off, true);
  }, [armed]);

  const pos = live ?? saved;
  if (!onChange || !src) return { src, pos, frame: {}, img: { style: photoStyle(pos) }, className: "", armed: false };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    pointer.current = e.pointerType;
    const frame = e.currentTarget;
    const control = (e.target as HTMLElement).closest("button, a, input, select, textarea");
    if (control && frame.contains(control)) return;
    if (e.button !== 0 || (e.pointerType !== "mouse" && !armed)) return;
    const img = frame.querySelector("img");
    if (!img?.naturalWidth || !img.clientWidth) return;
    // object-fit: cover — how far the scaled image overflows the box on each axis (layout px).
    const s = Math.max(img.clientWidth / img.naturalWidth, img.clientHeight / img.naturalHeight);
    const ox = img.naturalWidth * s - img.clientWidth;
    const oy = img.naturalHeight * s - img.clientHeight;
    if (ox < 1 && oy < 1) return;
    // Screen px → layout px when the preview sits in a scaled frame.
    const zoom = img.getBoundingClientRect().width / img.clientWidth || 1;
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, start: saved ?? CENTRE, kx: ox >= 1 ? 100 / ox / zoom : 0, ky: oy >= 1 ? 100 / oy / zoom : 0, last: null };
    try {
      frame.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone (e.g. released between events): moves still arrive while it is over the photo.
    }
    e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.x0;
    const dy = e.clientY - g.y0;
    if (!g.last && Math.abs(dx) + Math.abs(dy) < 4) return;
    // Dragging the photo right shows more of its left side: the focal point moves left.
    g.last = { x: clamp(g.start.x - dx * g.kx), y: clamp(g.start.y - dy * g.ky) };
    setLive(g.last);
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    drag.current = null;
    if (g.last) {
      swallow.current = true;
      onChange(g.last);
    }
    setLive(null);
  };
  // A drag, or the tap that selects a photo on touch, must not also click (e.g. open the album lightbox).
  const onClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    const tapToArm = pointer.current !== "mouse" && !armed;
    if (!swallow.current && !tapToArm) return;
    swallow.current = false;
    if (tapToArm) setArmed(true);
    e.preventDefault();
    e.stopPropagation();
  };
  const onDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!saved) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(null);
  };

  return {
    src,
    pos,
    frame: { ref: frameRef, onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end, onClickCapture, onDoubleClick },
    img: { style: photoStyle(pos), draggable: false },
    className: `adjustable${armed ? " armed" : ""}${live ? " dragging" : ""}`,
    armed,
  };
}
