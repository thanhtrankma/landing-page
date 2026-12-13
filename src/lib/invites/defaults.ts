import { lunarLabel } from "./lunar";
import { demoSlug, emptyBank, INVITE_THEMES, themeDef, SECTION_KEYS, type InviteData, type InviteEvent, type InviteTheme, type SectionKey } from "./types";

// Starting content for a new invitation, and the public demo (/thiep/mau-song-hy).

/** A Saturday about four months from now, as yyyy-mm-dd. */
export function suggestedDate(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth() + 4, 1);
  while (d.getDay() !== 6) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const dayBefore = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d - 1));
  return t.toISOString().slice(0, 10);
};

export function defaultInvite(date = suggestedDate(), theme: InviteTheme = "song-hy", color = ""): InviteData {
  const eve = dayBefore(date);
  return {
    theme,
    color: themeDef(theme).variants.some((v) => v.id === color) ? color : "",
    groomName: "Dũng Thành",
    brideName: "Thuỳ Trang",
    groomFullName: "Trần Dũng Thành",
    brideFullName: "Ninh Thị Thuỳ Trang",
    groomTitle: "Trưởng nam",
    brideTitle: "Út nữ",
    groomFirst: true,
    announcement: "Trân trọng báo tin lễ thành hôn của con chúng tôi",
    date,
    cover: "",
    couplePhoto: "",
    highlights: ["", "", ""],
    groomFamily: { title: "Nhà trai", parents: "Bố: Trần Văn Thiện\nMẹ: Trần Thị Thu Doan", address: "Thôn Mỹ Khê, xã Quyết Thắng, Hải Phòng" },
    brideFamily: { title: "Nhà gái", parents: "Bố: Ninh Văn Thảo\nMẹ: Lại Thị Thu Hường", address: "Thôn Điền Viên, xã An Khánh, Hải Phòng" },
    inviteHeading: "Trân trọng kính mời",
    inviteLine: "Tham dự lễ cưới của chúng tôi",
    quote: "Hôn nhân là chuyện cả đời,\nYêu người vừa ý, cưới người mình thương…",
    defaultGuest: "Quý khách",
    events: [
      { id: "vu-quy", kind: "ceremony", title: "Lễ vu quy", time: "09:00", welcomeTime: "", startTime: "", date: eve, lunar: lunarLabel(eve), venue: "Tư gia nhà gái", address: "", mapUrl: "", showMap: false },
      { id: "tiec-cuoi", kind: "party", title: "Tiệc mừng lễ cưới", time: "17:00", welcomeTime: "17:00", startTime: "18:00", date, lunar: lunarLabel(date), venue: "Trung tâm tiệc cưới Hoa Sen", address: "123 Lê Lợi, Quận 1, TP. Hồ Chí Minh", mapUrl: "", showMap: true },
    ],
    gallery: [],
    gift: { enabled: false, groom: emptyBank(), bride: emptyBank() },
    rsvp: {
      enabled: true,
      mode: "button",
      limit: null,
      questions: [{ id: "xe", label: "Bạn có cần xe đưa đón không?", type: "choice", options: ["Có", "Không"] }],
    },
    thanks: "Từ tận đáy lòng, chúng mình cảm ơn bạn đã dành tình cảm và sự hiện diện cho ngày vui này. Chính bạn đã góp phần làm nên một kỷ niệm hạnh phúc mà chúng mình sẽ luôn trân trọng.",
    thanksPhoto: "",
    music: { src: "", title: "" },
    petals: true,
    // Song Hỷ opens straight onto the card, like the printed original; the others start with the envelope.
    // The LoveCard-style themes open straight onto the card, like the originals.
    intro: !["song-hy", "vang-do", "do-do"].includes(theme),
    show: Object.fromEntries(SECTION_KEYS.map((k) => [k, !["schedule", "dressCode"].includes(k)])) as Record<SectionKey, boolean>,
    schedule: {
      title: "Lịch trình ngày cưới",
      items: [
        { time: "17:00", label: "Đón khách" },
        { time: "18:00", label: "Khai tiệc" },
        { time: "19:00", label: "Cắt bánh & nâng ly" },
        { time: "21:00", label: "Kết thúc tiệc" },
      ],
    },
    dressCode: { note: "Rất vui nếu bạn chọn trang phục theo tông màu của tiệc cưới", colors: ["#f5efe6", "#d9b5a0", "#8a5a44"] },
    lang: "vi",
    en: {
      inviteHeading: "Respectfully invite",
      inviteLine: "to celebrate our wedding",
      announcement: "We joyfully announce the wedding of our children",
      quote: "",
      thanks: "Thank you from the bottom of our hearts for sharing this special day with us.",
      groomFamily: "Groom's family",
      brideFamily: "Bride's family",
    },
  };
}

export const DEMO_SLUG = demoSlug("song-hy");
/** Theme demos live at /thiep/mau-<theme>, served from code. */
export const demoBySlug = (slug: string) => {
  const [base, color = ""] = slug.split("--");
  const t = INVITE_THEMES.find((x) => demoSlug(x.id) === base);
  if (!t || (color && !t.variants.some((v) => v.id === color))) return undefined;
  return { theme: t.id, color };
};
/** Which family sends the demo card: /thiep/mau-<theme> is the groom's, ?nha=gai the bride's. */
export type DemoSide = "trai" | "gai";

const DEMO_DATE = "2027-01-17";
const DEMO_LUNAR = "(Tức ngày 10 tháng Chạp năm Bính Ngọ)";
const demoPhoto = (n: number) => `/images/thiep-demo/anh-${String(n).padStart(2, "0")}.webp`;
const demoEvent = (id: string, kind: InviteEvent["kind"], title: string, time: string, venue: string, address: string): InviteEvent => ({
  id, kind, title, time, welcomeTime: "", startTime: "", date: DEMO_DATE, lunar: DEMO_LUNAR, venue, address, mapUrl: "", showMap: true,
});

/** The theme demos: a real couple's photos, both ceremonies on 17/01/2027 and the groom's gift QR. */
export const demoInvite = (theme: InviteTheme = "song-hy", color = "", side: DemoSide = "trai"): InviteData => {
  const d = defaultInvite(DEMO_DATE, theme, color);
  const groomHome = "Thôn Mỹ Khê, xã Quyết Thắng, Hải Phòng";
  const party =
    side === "trai"
      ? demoEvent("tiec-cuoi", "party", "Tiệc mừng lễ cưới", "09:30", "Tư gia nhà trai", groomHome)
      : demoEvent("tiec-cuoi", "party", "Tiệc mừng lễ cưới", "09:30", "Nhà văn hoá thôn Điền Viên", "Thôn Điền Viên, xã An Khánh, Hải Phòng");
  const ceremony = demoEvent("thanh-hon", "ceremony", "Lễ thành hôn", "13:00", "Tư gia nhà trai", groomHome);
  return {
    ...d,
    groomFirst: side === "trai",
    cover: demoPhoto(1),
    couplePhoto: demoPhoto(8),
    // Two themes show highlights[0] / [1] as the groom's and the bride's portraits.
    highlights: [demoPhoto(7), demoPhoto(11), demoPhoto(3)],
    gallery: [2, 4, 6, 9, 10, 5, 13, 12].map(demoPhoto),
    thanksPhoto: demoPhoto(14),
    events: [party, ceremony],
    schedule: {
      title: "Lịch trình ngày cưới",
      items: [
        { time: "09:30", label: "Đón khách & khai tiệc" },
        { time: "13:00", label: "Lễ thành hôn" },
      ],
    },
    gift: {
      enabled: true,
      groom: { ...emptyBank(), bank: "Techcombank", code: "TCB", account: "1907 4114 5220 11", holder: "TRAN DUNG THANH", qr: "/images/thiep-demo/qr-chu-re.webp" },
      bride: emptyBank(),
    },
  };
};
