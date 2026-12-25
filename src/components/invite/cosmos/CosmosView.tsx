"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type TouchEvent } from "react";
import { splitPhoto, type PublicWish } from "@/lib/invites/types";
import { T, useInvite } from "../lang";
import { WishForm } from "../sections";
import type { ThemeCtx } from "../themes/types";
import { cosmosColors } from "./colors";
import CosmosCanvas from "./CosmosCanvas";
import "./cosmos.css";
import type { CosmosData } from "./types";

// The universe view of a card: the 3D scene fills the screen; this adds the few words, buttons and viewers over it.
// Without WebGL (.iv has data-cosmos="off") cosmos.css shows .cv-flat instead, an ordinary page of the same photos
// and wishes. The dialogs are position: fixed, so nothing around them may have a filter or transform.

/** A modal layer: Escape and a tap beside the content close it, Tab stays inside, focus returns afterwards. */
function Dialog({ label, className, onClose, onKey, onSwipe, children }: {
  label: string;
  className: string;
  onClose: () => void;
  onKey?: (key: string) => void;
  onSwipe?: (step: 1 | -1) => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const shownAt = useRef(0);
  const touchX = useRef<number | null>(null);
  useEffect(() => {
    const back = document.activeElement;
    shownAt.current = performance.now();
    box.current?.focus({ preventScroll: true });
    return () => {
      if (back instanceof HTMLElement) back.focus({ preventScroll: true });
    };
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") return onClose();
    if (e.key !== "Tab") return onKey?.(e.key);
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), input:not([tabindex]), textarea")];
    const [first, last] = [stops[0], stops[stops.length - 1]];
    const at = document.activeElement;
    if (!first || (e.shiftKey ? at !== first && at !== box.current : at !== last)) return;
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  };
  // The scene opens dialogs on pointer-up; the click of that same tap then lands on the new dialog.
  const onClickCapture = (e: MouseEvent) => {
    if (performance.now() - shownAt.current > 350) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const onTouchEnd = (e: TouchEvent) => {
    const dx = touchX.current === null ? 0 : e.changedTouches[0].clientX - touchX.current;
    touchX.current = null;
    if (Math.abs(dx) > 45) onSwipe?.(dx < 0 ? 1 : -1);
  };
  return (
    <div
      ref={box}
      className={className}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onClickCapture={onClickCapture}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onTouchStart={(e) => (touchX.current = e.touches.length === 1 ? e.touches[0].clientX : null)}
      onTouchEnd={onTouchEnd}
    >
      {children}
    </div>
  );
}

const Close = ({ className, onClose }: { className: string; onClose: () => void }) => (
  <button type="button" className={className} onClick={onClose} aria-label="Đóng">
    ×
  </button>
);

/** Steps through a list with arrows, keys and swipes, starting again at the end. */
const stepper = (index: number, count: number, set: (i: number) => void) => {
  const go = (step: number) => count > 1 && set((index + step + count) % count);
  return { go, onSwipe: go, onKey: (key: string) => (key === "ArrowRight" ? go(1) : key === "ArrowLeft" && go(-1)) };
};

const Steps = ({ at, of, go, what }: { at: number; of: number; go: (step: number) => void; what: string }) => (
  <p className="cv-steps">
    <button type="button" onClick={() => go(-1)} aria-label={`${what} trước`}>
      ‹
    </button>
    <span aria-live="polite">
      {at + 1} / {of}
    </span>
    <button type="button" onClick={() => go(1)} aria-label={`${what} sau`}>
      ›
    </button>
  </p>
);

/** One photo in a glowing glass frame, lit by its own colours, with the whole album in a strip below. */
function PhotoViewer({ photos, index, onIndex, onClose }: { photos: string[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const { go, ...moves } = stepper(index, photos.length, onIndex);
  const strip = useRef<HTMLDivElement>(null);
  // The side the next photo comes from.
  const [seen, setSeen] = useState({ index, side: 0 });
  if (seen.index !== index) {
    const step = index - seen.index;
    const wraps = photos.length > 2 && Math.abs(step) === photos.length - 1;
    setSeen({ index, side: Math.sign(step) * (wraps ? -1 : 1) });
  }
  const src = photos[index];
  useEffect(() => {
    const box = strip.current;
    const on = box?.children[index];
    if (box && on instanceof HTMLElement) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2, behavior: "smooth" });
    for (const step of [1, -1]) new Image().src = photos[(index + step + photos.length) % photos.length];
  }, [index, photos]);
  return (
    <Dialog label="Album ảnh" className="cv-photo" onClose={onClose} {...moves}>
      <div className="cv-stage">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={`light-${index}`} className="cv-light" src={src} alt="" aria-hidden="true" />
        <figure key={index} className={["prev", "", "next"][seen.side + 1]}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={`Ảnh cưới ${index + 1}`} draggable={false} />
          <Close className="iv-modal-close" onClose={onClose} />
        </figure>
      </div>
      {photos.length > 1 && (
        <div className="cv-album">
          {/* Scrolling the strip must not also turn the photo. */}
          <div className="cv-thumbs" ref={strip} onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
            {photos.map((p, i) => (
              <button key={p} type="button" className={i === index ? "on" : ""} onClick={() => onIndex(i)} aria-label={`Xem ảnh ${i + 1}`} aria-current={i === index || undefined}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p} alt="" draggable={false} />
              </button>
            ))}
          </div>
          <Steps at={index} of={photos.length} go={go} what="Ảnh" />
        </div>
      )}
    </Dialog>
  );
}

function Letter({ wishes, index, onIndex, onClose }: { wishes: PublicWish[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const { go, ...moves } = stepper(index, wishes.length, onIndex);
  const w = wishes[index];
  return (
    <Dialog label="Lời chúc" className="iv-modal" onClose={onClose} {...moves}>
      <div className="iv-modal-card cv-letter">
        <Close className="iv-modal-close" onClose={onClose} />
        <figure key={w.id} aria-live="polite">
          <blockquote>{w.message}</blockquote>
          <figcaption>{w.name}</figcaption>
        </figure>
        {wishes.length > 1 && <Steps at={index} of={wishes.length} go={go} what="Lời chúc" />}
      </div>
    </Dialog>
  );
}

/** Lines break between the tips, not inside one. */
const Hint = ({ parts, className }: { parts: string[]; className?: string }) => <span className={className}>{parts.map((p) => p.replaceAll(" ", "\u00a0")).join("\u00a0· ")}</span>;

const Wishes = ({ wishes, className }: { wishes: PublicWish[]; className: string }) => (
  <ul className={className} aria-label="Lời chúc">
    {wishes.map((w) => (
      <li key={w.id}>
        <q>{w.message}</q> <b>{w.name}</b>
      </li>
    ))}
  </ul>
);

export default function CosmosView({ d, names, title, date, guestName, opened, wishList, sampleWishes, openCard }: ThemeCtx & { openCard?: () => void }) {
  const { preview } = useInvite();
  const [photo, setPhoto] = useState<number | null>(null);
  const [wish, setWish] = useState<number | null>(null);
  const [writing, setWriting] = useState(false);
  const [explored, setExplored] = useState(false);
  // Wishes sent during this visit. Not part of `data`: that would rebuild the scene, which adds them by itself.
  const [sent, setSent] = useState<PublicWish[]>([]);
  const { c1, c2 } = cosmosColors(d.theme, d.color);
  const data = useMemo<CosmosData>(() => {
    const first = d.cover || d.couplePhoto || d.highlights.find(Boolean) || d.gallery[0] || "";
    const { src, pos } = splitPhoto(first);
    const all = [...(d.show.gallery ? d.gallery : []), d.couplePhoto, ...d.highlights, d.thanksPhoto, d.cover].map((p) => splitPhoto(p).src);
    return {
      first: d.groomName,
      second: d.brideName,
      date: date ? `${date.dd} . ${date.mm} . ${date.y}` : "",
      cover: src,
      coverPos: pos,
      photos: [...new Set(all)].filter((p) => p && p !== src),
      wishes: d.show.guestbook ? wishList : [],
      meteors: d.petals,
    };
  }, [d, date, wishList]);
  const wishes = [...sent, ...data.wishes];
  const invited = guestName !== (d.defaultGuest || "Quý khách");
  const sample = sampleWishes && wishes.length > 0;

  return (
    <main className={`cv${explored ? " explored" : ""}`}>
      <CosmosCanvas
        data={data}
        c1={c1}
        c2={c2}
        opened={opened}
        embedded={preview}
        onPhoto={setPhoto}
        onWish={(w) => setWish(Math.max(0, wishes.findIndex((x) => x.id === w.id)))}
        onCard={() => openCard?.()}
        onExplore={() => setExplored(true)}
      />

      {opened && (
        <>
          <header className="cv-head">
            <h1>{names}</h1>
            {data.date && <p>{data.date}</p>}
            {invited && (
              <p className="cv-guest">
                Kính gửi <b>{guestName}</b>
              </p>
            )}
            {sample && <small>Lời chúc minh hoạ</small>}
          </header>
          <p className="cv-hint">
            {preview ? (
              <Hint parts={["Kéo để xoay", "chạm vào ảnh, lời chúc"]} />
            ) : (
              <>
                <Hint className="touch" parts={["Vuốt để xoay", "chụm để phóng to", "chạm vào ảnh, lời chúc"]} />
                <Hint className="mouse" parts={["Kéo để xoay", "lăn chuột để phóng to", "nhấp vào ảnh, lời chúc"]} />
              </>
            )}
          </p>

          <div className="cv-flat">
            {data.cover && (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="cv-cover" src={data.cover} alt={`Ảnh cưới ${title}`} />
            )}
            {data.photos.length > 0 && (
              <div className="cv-grid">
                {data.photos.map((src, i) => (
                  <button key={src} type="button" onClick={() => setPhoto(i)} aria-label={`Xem ảnh ${i + 1}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt="" loading="lazy" />
                  </button>
                ))}
              </div>
            )}
            <Wishes wishes={wishes} className="cv-wishes" />
            {openCard && (
              <button type="button" className="cv-star" onClick={openCard}>
                Xem thiệp cưới
              </button>
            )}
          </div>
          <Wishes wishes={wishes} className="cv-sr" />

          {d.show.guestbook && (
            <button type="button" className="cv-send" onClick={() => setWriting(true)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 2.5c.8 6 3.5 8.7 9.5 9.5-6 .8-8.7 3.5-9.5 9.5-.8-6-3.5-8.7-9.5-9.5 6-.8 8.7-3.5 9.5-9.5z" />
              </svg>
              <T vi="Gửi lời chúc" en="Send a wish" />
            </button>
          )}
        </>
      )}

      {photo !== null && data.photos[photo] && <PhotoViewer photos={data.photos} index={photo} onIndex={setPhoto} onClose={() => setPhoto(null)} />}
      {wish !== null && wishes[wish] && <Letter wishes={wishes} index={wish} onIndex={setWish} onClose={() => setWish(null)} />}
      {writing && (
        <Dialog label="Gửi lời chúc" className="iv-modal" onClose={() => setWriting(false)}>
          <div className="iv-modal-card">
            <Close className="iv-modal-close" onClose={() => setWriting(false)} />
            <h2>
              <T vi="Gửi một vì sao" en="Send a star" />
            </h2>
            <p>Lời chúc của bạn sẽ bay vào vũ trụ của hai chúng mình.</p>
            <WishForm
              onSent={(w) => {
                setSent((all) => [w, ...all]);
                setExplored(true); // the hint would cover the new wish
                setWriting(false);
              }}
            />
          </div>
        </Dialog>
      )}
    </main>
  );
}
