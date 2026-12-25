import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import Invitation from "@/components/invite/Invitation";
import { BAR_COLOR, COSMOS_VALUE, VIEW_PARAM, type InviteView } from "@/components/invite/view";
import { guestByCode } from "@/lib/invites/guests";
import { getPublicInvite, listPublicWishes } from "@/lib/invites/server";
import { inviteTitle, isSide, parseDate, splitPhoto, viewForSide } from "@/lib/invites/types";

// The shared invitation. ?k=<code> = a guest's personal link (name, greeting, RSVP tied to the guest);
// ?khach=<tên> (or ?ten= / ?name= / ?guest=) = a quick personalised greeting without a guest record.
// ?xem=vu-tru opens the card in its 3D universe view (same data; the guest can switch with a button).
// A guest of one family (or a general link with ?nha=trai / ?nha=gai) only sees that family's events and account.

const guestFrom = (sp: Record<string, string | string[] | undefined>) => {
  const v = sp.khach ?? sp.ten ?? sp.name ?? sp.guest ?? sp.to;
  return typeof v === "string" ? v.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 60) : "";
};

const codeFrom = (sp: Record<string, string | string[] | undefined>) => (typeof sp.k === "string" ? sp.k.trim().toLowerCase() : "");
const sideParam = (sp: Record<string, string | string[] | undefined>) => (isSide(sp.nha) ? sp.nha : null);

const viewFrom = (sp: Record<string, string | string[] | undefined>): InviteView => (sp[VIEW_PARAM] === COSMOS_VALUE ? "cosmos" : "card");

export async function generateViewport({ searchParams }: PageProps<"/thiep/[slug]">): Promise<Viewport> {
  return { themeColor: BAR_COLOR[viewFrom(await searchParams)] };
}

export async function generateMetadata({ params, searchParams }: PageProps<"/thiep/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const sp = await searchParams;
  const invite = await getPublicInvite(slug, false);
  if (!invite) return { title: "Không tìm thấy thiệp", robots: { index: false } };
  const code = codeFrom(sp);
  const personal = invite.id && code ? await guestByCode(invite.id, code).catch(() => undefined) : undefined;
  const d = viewForSide(invite.data, personal?.side ?? sideParam(sp));
  const date = parseDate(d.date);
  const guest = personal?.name ?? guestFrom(sp);
  const title = inviteTitle(d);
  const description = `${guest ? `Kính gửi ${guest}. ` : ""}Trân trọng kính mời bạn đến chung vui${date ? ` ngày ${date.dd}.${date.mm}.${date.y}` : ""}.`;
  const image = splitPhoto(d.cover || d.couplePhoto).src;
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, type: "website", ...(image ? { images: [{ url: image }] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default async function InvitationPage({ params, searchParams }: PageProps<"/thiep/[slug]">) {
  const { slug } = await params;
  const sp = await searchParams;
  const invite = await getPublicInvite(slug, true);
  if (!invite) notFound();
  const code = codeFrom(sp);
  const personal = invite.id && code ? await guestByCode(invite.id, code).catch(() => undefined) : undefined;
  // A personal link's family wins over ?nha=; a guest shared by both families sees everything.
  const data = viewForSide(invite.data, personal ? personal.side : sideParam(sp));
  const wishes = invite.id && invite.data.show.guestbook ? await listPublicWishes(invite.id).catch(() => []) : [];
  const guest = personal ? { code: personal.code, name: personal.name, greeting: personal.greeting, maxPeople: personal.maxPeople } : guestFrom(sp);
  return <Invitation data={data} slug={invite.id ? slug : null} demo={!invite.id} guest={guest} initialWishes={wishes} view={viewFrom(sp)} />;
}
