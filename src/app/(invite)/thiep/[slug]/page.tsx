import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Invitation from "@/components/invite/Invitation";
import { guestByCode } from "@/lib/invites/guests";
import { getPublicInvite, listPublicWishes } from "@/lib/invites/server";
import { inviteTitle, parseDate, splitPhoto } from "@/lib/invites/types";

// The shared invitation. ?k=<code> = a guest's personal link (name, greeting, RSVP tied to the guest);
// ?khach=<tên> (or ?ten= / ?name= / ?guest=) = a quick personalised greeting without a guest record.

const guestFrom = (sp: Record<string, string | string[] | undefined>) => {
  const v = sp.khach ?? sp.ten ?? sp.name ?? sp.guest ?? sp.to;
  return typeof v === "string" ? v.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 60) : "";
};

const codeFrom = (sp: Record<string, string | string[] | undefined>) => (typeof sp.k === "string" ? sp.k.trim().toLowerCase() : "");
/** Theme demos only: ?nha=gai shows the bride's family card instead of the groom's. */
const sideFrom = (sp: Record<string, string | string[] | undefined>) => (sp.nha === "gai" ? "gai" : "trai");

export async function generateMetadata({ params, searchParams }: PageProps<"/thiep/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const sp = await searchParams;
  const invite = await getPublicInvite(slug, false, sideFrom(sp));
  if (!invite) return { title: "Không tìm thấy thiệp", robots: { index: false } };
  const d = invite.data;
  const date = parseDate(d.date);
  const code = codeFrom(sp);
  const personal = invite.id && code ? await guestByCode(invite.id, code).catch(() => undefined) : undefined;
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
  const invite = await getPublicInvite(slug, true, sideFrom(sp));
  if (!invite) notFound();
  const code = codeFrom(sp);
  const personal = invite.id && code ? await guestByCode(invite.id, code).catch(() => undefined) : undefined;
  const wishes = invite.id && invite.data.show.guestbook ? await listPublicWishes(invite.id).catch(() => []) : [];
  const guest = personal ? { code: personal.code, name: personal.name, greeting: personal.greeting, maxPeople: personal.maxPeople } : guestFrom(sp);
  return <Invitation data={invite.data} slug={invite.id ? slug : null} demo={!invite.id} guest={guest} initialWishes={wishes} />;
}
