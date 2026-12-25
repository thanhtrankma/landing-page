"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ComponentType, type CSSProperties } from "react";
import { sampleWishes } from "@/lib/invites/defaults";
import { parseDate, themeVariant, type InviteData, type InviteTheme, type PhotoPos, type PublicWish } from "@/lib/invites/types";
// Base styles first: each theme component imports its own stylesheet, which must load after these.
import "./invitation.css";
import "./themes/themes.css";
import { initials, Petals, SongHy } from "./parts";
import { cosmosColors } from "./cosmos/colors";
import CosmosView from "./cosmos/CosmosView";
import { InviteCtx, type GuestInfo } from "./lang";
import { DressCode, Guestbook, Rsvp, Schedule } from "./sections";
import DongNoiTheme from "./themes/DongNoi";
import PhongBiHongTheme from "./themes/PhongBiHong";
import SongHyTheme from "./themes/SongHy";
import ToiGianTheme from "./themes/ToiGian";
import VangDoTheme from "./themes/VangDo";
import DoDoTheme from "./themes/DoDo";
import LongPhungTheme from "./themes/LongPhung";
import HoangKimTheme from "./themes/HoangKim";
import BaroqueTheme from "./themes/Baroque";
import MauNuocTheme from "./themes/MauNuoc";
import CoPhucTheme from "./themes/CoPhuc";
import SongHacTheme from "./themes/SongHac";
import ToDuyenTheme from "./themes/ToDuyen";
import VuonKinhTheme from "./themes/VuonKinh";
import RenTheuTheme from "./themes/RenTheu";
import LauDaiTheme from "./themes/LauDai";
import ChibiTheme from "./themes/Chibi";
import LienHoaTheme from "./themes/LienHoa";
import BachSuTheme from "./themes/BachSu";
import HoaKhoTheme from "./themes/HoaKho";
import AnhDaoTheme from "./themes/AnhDao";
import type { ThemeCtx } from "./themes/types";
import { BAR_COLOR, COSMOS_VALUE, VIEW_PARAM, type InviteView } from "./view";

// The online wedding invitation: a mobile-first page shared by link. This shell owns the intro screen, music,
// petals and scroll reveal; the chosen theme lays out the sections. Rendered by /thiep/[slug] and, with
// `preview`, inside the builder's phone frame.

export type InvitationProps = {
  data: InviteData;
  /** Public slug: enables the RSVP and guestbook forms. Null for the builder preview and the demos. */
  slug?: string | null;
  /** A personal link's guest (?k=code), or a plain name from ?khach=. */
  guest?: GuestInfo | string;
  initialWishes?: PublicWish[];
  preview?: boolean;
  demo?: boolean;
  /** Every card can be seen as its own design or as a 3D universe made from the same data. */
  view?: InviteView;
  /** Editor preview: drag a photo in its frame to set its focal point. */
  onPhotoMove?: (src: string, pos: PhotoPos | null) => void;
};

const THEMES: Record<InviteTheme, ComponentType<ThemeCtx>> = {
  "song-hy": SongHyTheme,
  "phong-bi-hong": PhongBiHongTheme,
  "toi-gian": ToiGianTheme,
  "dong-noi": DongNoiTheme,
  "vang-do": VangDoTheme,
  "do-do": DoDoTheme,
  "long-phung": LongPhungTheme,
  "hoang-kim": HoangKimTheme,
  baroque: BaroqueTheme,
  "mau-nuoc": MauNuocTheme,
  "co-phuc": CoPhucTheme,
  "song-hac": SongHacTheme,
  "to-duyen": ToDuyenTheme,
  "vuon-kinh": VuonKinhTheme,
  "ren-theu": RenTheuTheme,
  "lau-dai": LauDaiTheme,
  "chibi": ChibiTheme,
  "lien-hoa": LienHoaTheme,
  "bach-su": BachSuTheme,
  "hoa-kho": HoaKhoTheme,
  "anh-dao": AnhDaoTheme,
};

const Heart = () => (
  <svg className="iv-intro-heart" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 21s-7.5-4.6-9.6-9.3C1 8.4 3.2 5 6.6 5c2 0 3.6 1.1 5.4 3 1.8-1.9 3.4-3 5.4-3 3.4 0 5.6 3.4 4.2 6.7C19.5 16.4 12 21 12 21z" />
  </svg>
);

/** Bride's side first: swap what the themes read as "first" (groom*) and "second" (bride*). */
function brideFirst(d: InviteData): InviteData {
  return {
    ...d,
    groomName: d.brideName,
    brideName: d.groomName,
    groomFullName: d.brideFullName,
    brideFullName: d.groomFullName,
    groomTitle: d.brideTitle,
    brideTitle: d.groomTitle,
    groomFamily: d.brideFamily,
    brideFamily: d.groomFamily,
    en: { ...d.en, groomFamily: d.en.brideFamily, brideFamily: d.en.groomFamily },
  };
}

export default function Invitation({ data: raw, slug = null, guest, initialWishes = [], preview = false, demo = false, view: startView = "card", onPhotoMove }: InvitationProps) {
  const guestInfo = typeof guest === "object" ? guest : null;
  // A personal greeting replaces the general invitation line for that guest.
  const withGreeting = guestInfo?.greeting ? { ...raw, inviteLine: guestInfo.greeting, en: { ...raw.en, inviteLine: "" } } : raw;
  const d = raw.groomFirst ? withGreeting : brideFirst(withGreeting);
  const root = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  // Without the intro the card is open from the start (and music waits for the first tap).
  const [opened, setOpened] = useState(preview || !d.intro);
  const [playing, setPlaying] = useState(false);
  // The editor switches the view from outside; on the page the guest switches it with the round button.
  const [chosen, setChosen] = useState<InviteView | null>(null);
  const view = chosen ?? startView;
  const cosmos = view === "cosmos";
  const Theme = THEMES[d.theme] ?? SongHyTheme;
  const variant = cosmos ? cosmosColors(d.theme, d.color) : themeVariant(d.theme, d.color);
  const paletteVars = { "--c1": variant.c1, ...(variant.c2 ? { "--c2": variant.c2 } : {}) } as CSSProperties;

  const date = parseDate(d.date);
  const title = `${d.groomName} & ${d.brideName}`;
  const names = (
    <>
      <span className="iv-nw">{d.groomName}</span> <span className="iv-amp">&amp;</span> <span className="iv-nw">{d.brideName}</span>
    </>
  );
  const ctx: ThemeCtx = {
    d,
    names,
    title,
    date,
    mono: initials(d),
    guestName: (typeof guest === "string" ? guest : guest?.name)?.trim() || d.defaultGuest || "Quý khách",
    highlights: d.highlights.some(Boolean) ? d.highlights : [d.cover, d.couplePhoto, d.cover],
    mainEvent: d.events.find((e) => e.date === d.date) ?? d.events[0],
    show: d.show,
    opened,
    wishList: initialWishes.length || !(demo || preview) ? initialWishes : sampleWishes(),
    sampleWishes: !initialWishes.length && (demo || preview),
    labels: raw.groomFirst ? { first: "Chú rể", second: "Cô dâu" } : { first: "Cô dâu", second: "Chú rể" },
    wishes: (
      <>
        {d.show.schedule && <Schedule />}
        {d.show.dressCode && <DressCode />}
        {d.show.rsvp && d.rsvp.enabled && <Rsvp />}
        {d.show.guestbook && <Guestbook initial={initialWishes} />}
      </>
    ),
  };

  // Fade sections in as they scroll into view (skipped in the builder so edits show at once).
  useEffect(() => {
    if (preview || !opened) return;
    const els = root.current?.querySelectorAll(".iv-reveal") ?? [];
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }),
      { rootMargin: "0px 0px -8% 0px" },
    );
    els.forEach((el) => io.observe(el));
    // Blocks mounted later (bank cards behind "Gửi mừng cưới", new wishes…) must be revealed too.
    const mo = new MutationObserver((records) =>
      records.forEach((r) =>
        r.addedNodes.forEach((n) => {
          if (!(n instanceof Element)) return;
          if (n.matches(".iv-reveal:not(.in)")) io.observe(n);
          n.querySelectorAll(".iv-reveal:not(.in)").forEach((el) => io.observe(el));
        }),
      ),
    );
    if (root.current) mo.observe(root.current, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, [preview, opened, d.theme, view]);

  // Browsers only allow sound after a user gesture: with no "Mở thiệp" button, use the first tap anywhere.
  useEffect(() => {
    if (preview || d.intro || !d.music.src) return;
    const start = () => {
      const a = audio.current;
      if (a && a.paused) a.play().then(() => setPlaying(true)).catch(() => {});
    };
    window.addEventListener("pointerdown", start, { once: true });
    window.addEventListener("keydown", start, { once: true });
    return () => {
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
    };
  }, [preview, d.intro, d.music.src]);

  const toggleMusic = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) a.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    else {
      a.pause();
      setPlaying(false);
    }
  };

  // Keep the choice in the address, so a guest can pass on the link they are looking at.
  const switchView = () => {
    const url = new URL(window.location.href);
    if (cosmos) url.searchParams.delete(VIEW_PARAM);
    else url.searchParams.set(VIEW_PARAM, COSMOS_VALUE);
    window.history.replaceState(window.history.state, "", url);
    window.scrollTo({ top: 0, behavior: "instant" });
    const next = cosmos ? "card" : "cosmos";
    document.querySelector("meta[name=theme-color]")?.setAttribute("content", BAR_COLOR[next]);
    setChosen(next);
  };

  const open = () => {
    setOpened(true);
    const a = audio.current;
    if (a && d.music.src) a.play().then(() => setPlaying(true)).catch(() => {});
  };

  return (
    <InviteCtx.Provider value={{ d, guest: guestInfo, slug, preview, demo, onPhotoMove }}>
    <div ref={root} className={`iv ${cosmos ? "iv-cosmos" : `theme-${d.theme}`} ${preview ? "preview" : ""} ${opened ? "opened" : ""}`} style={paletteVars}>
      {!opened && d.intro && (
        <div className="iv-intro" role="dialog" aria-label="Thiệp mời cưới">
          <div className="iv-intro-card">
            {!cosmos && ["song-hy", "long-phung"].includes(d.theme) ? <SongHy size={72} /> : <Heart />}
            <p className="iv-intro-kicker">Thiệp mời cưới</p>
            <h1 className="iv-script">{names}</h1>
            {date && (
              <p className="iv-intro-date">
                {date.dd} . {date.mm} . {date.y}
              </p>
            )}
            <p className="iv-intro-guest">
              Kính gửi
              <b>{ctx.guestName}</b>
            </p>
            <button type="button" onClick={open}>
              Mở thiệp
            </button>
          </div>
        </div>
      )}

      {d.petals && opened && !cosmos && <Petals kind={["song-hy", "vang-do", "do-do", "long-phung"].includes(d.theme) ? "hearts" : "petals"} />}
      {d.music.src && <audio ref={audio} src={d.music.src} loop preload="none" onPause={() => setPlaying(false)} onPlay={() => setPlaying(true)} />}
      {d.music.src && opened && (
        <button type="button" className={`iv-music ${playing ? "on" : ""}`} onClick={(e) => { e.stopPropagation(); toggleMusic(); }} onPointerDown={(e) => e.stopPropagation()} aria-label={playing ? "Tắt nhạc" : "Bật nhạc"} title={d.music.title || "Nhạc nền"}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" />
          </svg>
        </button>
      )}

      {!preview && opened && (
        <button type="button" className={`iv-view ${cosmos ? "back" : ""}`} onClick={switchView}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {cosmos ? (
              <path d="M5 4h14v16H5zM8.5 9h7M8.5 13h7M10.5 17h3" />
            ) : (
              <>
                <circle cx="12" cy="12" r="4.6" />
                <path d="M7.9 14.1C4.4 16.6 2 18.6 2.6 19.6c.9 1.5 7.6-1 12.6-4.5C19.6 12 22.3 6.7 21.4 5.2c-.6-1-3.5-.1-7.3 1.9" />
              </>
            )}
          </svg>
          {cosmos ? "Xem thiệp" : "Xem vũ trụ 3D"}
        </button>
      )}

      {cosmos ? (
        <CosmosView {...ctx} openCard={preview ? undefined : switchView} />
      ) : (
        <main className="iv-page">
          <Theme {...ctx} />
          <footer className="iv-foot">
            Thiệp cưới online · <Link href="/cong-cu/thiep-cuoi-online">Tạo thiệp liên hệ Thành Trần nhé 🥰</Link>
          </footer>
        </main>
      )}
    </div>
    </InviteCtx.Provider>
  );
}
