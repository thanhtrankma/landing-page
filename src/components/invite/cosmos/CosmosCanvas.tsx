"use client";

import { useEffect, useRef } from "react";
import type { PublicWish } from "@/lib/invites/types";
import type { CosmosHandle } from "./engine";
import type { CosmosData } from "./types";

/** Sent on window by the guestbook when a guest's wish was saved. */
export const WISH_EVENT = "iv:wish";

/**
 * The universe itself. three.js is downloaded only here, after the page is readable. The .iv root around it gets
 * data-cosmos="on" when the scene runs and "off" when it cannot (no WebGL): the page shows a plain version then.
 */
export default function CosmosCanvas({ data, c1, c2, opened, embedded = false, ...on }: {
  data: CosmosData;
  c1: string;
  c2: string;
  opened: boolean;
  /** Editor preview: no arrival jump, and the wheel scrolls the page. */
  embedded?: boolean;
  onPhoto: (index: number) => void;
  onWish: (w: PublicWish) => void;
  onCard: () => void;
  onExplore?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<CosmosHandle | null>(null);
  const latest = useRef({ data, opened, on });
  const built = useRef(false);
  const arrived = useRef(false);
  useEffect(() => {
    latest.current = { data, opened, on };
    handle.current?.setOpened(opened);
  });

  const key = JSON.stringify([data, c1, c2]);
  useEffect(() => {
    const el = host.current;
    const root = el?.closest<HTMLElement>(".iv");
    if (!el || !root) return;
    let gone = false;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label", "Vũ trụ 3D: kéo để xoay, phím mũi tên để xoay, + và - để phóng to, thu nhỏ");
    const stop = () => {
      handle.current?.dispose();
      handle.current = null;
      canvas.remove();
    };
    const fail = () => {
      stop();
      if (!gone) root.dataset.cosmos = "off";
    };
    // Typing in the editor changes the data on every key: wait for a pause before rebuilding.
    const timer = setTimeout(async () => {
      built.current = true;
      try {
        const { mountCosmos } = await import("./engine");
        if (gone) return;
        el.append(canvas);
        handle.current = mountCosmos(canvas, {
          root,
          data: latest.current.data,
          c1,
          c2,
          embedded,
          opened: arrived.current || (embedded && latest.current.opened),
          onPhoto: (i) => latest.current.on.onPhoto(i),
          onWish: (w) => latest.current.on.onWish(w),
          onCard: () => latest.current.on.onCard(),
          onExplore: () => latest.current.on.onExplore?.(),
          onFail: fail,
        });
        // A card without the "Mở thiệp" cover, or a guest switching views, still arrives with the jump, once.
        handle.current.setOpened(latest.current.opened);
        arrived.current = latest.current.opened;
        root.dataset.cosmos = "on";
      } catch (e) {
        console.warn("[thiep] 3D view unavailable:", (e as Error).message);
        fail();
      }
    }, built.current ? 500 : 0);
    const onWish = (e: Event) => handle.current?.addWish((e as CustomEvent<PublicWish>).detail);
    window.addEventListener(WISH_EVENT, onWish);
    return () => {
      gone = true;
      clearTimeout(timer);
      window.removeEventListener(WISH_EVENT, onWish);
      stop();
      delete root.dataset.cosmos;
    };
  }, [key, c1, c2, embedded]);

  return <div ref={host} className="cv-canvas" />;
}
