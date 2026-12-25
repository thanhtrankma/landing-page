import { fail, ok, readJson, sameOrigin } from "@/lib/cards/http";
import { sendMail, validEmail } from "@/lib/account/server";
import { addMember, inviteOwner, leaveInvite, listMembers, MAX_MEMBERS, removeMember, type Role } from "@/lib/invites/access";
import { guard } from "@/lib/invites/http";
import { getInvite } from "@/lib/invites/server";
import { inviteTitle } from "@/lib/invites/types";
import { rateLimit } from "@/lib/rate-limit";
import { publicOrigin } from "@/lib/request-origin";

// "Người cùng quản lý": people who edit the card and its guest list with the owner. Everyone in it sees the
// list; only the owner invites and removes people; an invited person can leave.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function snapshot(id: string, role: Role, me: string) {
  const [members, owner] = await Promise.all([listMembers(id), inviteOwner(id)]);
  return { members, owner, role, me };
}

export async function GET(request: Request, ctx: RouteContext<"/api/invites/[id]/members">) {
  const { id } = await ctx.params;
  const g = await guard(request, id, ["owner", "editor"]);
  if ("denied" in g) return g.denied;
  return ok(await snapshot(id, g.role, g.user?.email ?? ""));
}

export async function POST(request: Request, ctx: RouteContext<"/api/invites/[id]/members">) {
  const { id } = await ctx.params;
  if (!sameOrigin(request)) return fail("Yêu cầu không hợp lệ.", 403);
  const g = await guard(request, id, ["owner", "editor"]);
  if ("denied" in g) return g.denied;
  if (!g.user) return fail("Phiên đăng nhập đã hết, hãy đăng nhập lại.", 401);
  const { role, user } = g;
  const body = await readJson(request);

  if (body?.leave) {
    if (role === "owner") return fail("Chủ thiệp không thể rời thiệp của mình.");
    await leaveInvite(id, user.email);
    return ok({ left: true });
  }
  if (role !== "owner") return fail("Chỉ chủ thiệp mới mời hoặc bớt người được.", 403);
  if (body?.remove) {
    await removeMember(id, String(body.remove));
    return ok(await snapshot(id, role, user.email));
  }

  const email = String(body?.email ?? "").trim().toLowerCase();
  if (!validEmail(email)) return fail("Email không hợp lệ.");
  if (email === user.email) return fail("Đây là email của bạn.");
  if (!rateLimit(`invite:member:${user.id}`, 30, 60 * 60_000).ok) return fail("Bạn mời quá nhiều lần, vui lòng thử lại sau.", 429);
  const current = await listMembers(id);
  if (current.some((m) => m.email === email)) return fail("Email này đã có trong danh sách.");
  if (current.length >= MAX_MEMBERS) return fail(`Mỗi thiệp mời tối đa ${MAX_MEMBERS} người.`);
  await addMember(id, email);

  // The invitation counts even when the email fails: the owner can still send the message themselves.
  let emailed = false;
  try {
    const invite = await getInvite(id);
    const title = invite ? inviteTitle(invite.data) : "thiệp cưới";
    const who = user.name || user.email;
    const link = `${publicOrigin(request)}/cong-cu/thiep-cuoi-online/quan-ly?moi=${id}`;
    const text = `${who} mời bạn cùng quản lý ${title} trên SuperLanding (sửa thiệp, quản lý khách mời). Mở ${link} và đăng nhập bằng email ${email}.`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:460px;margin:auto;padding:24px;color:#0b2a3c">
      <h2 style="margin:0 0 12px">Bạn được mời cùng quản lý thiệp cưới</h2>
      <p style="margin:0 0 16px"><b>${esc(who)}</b> mời bạn cùng quản lý <b>${esc(title)}</b>: sửa thiệp và quản lý danh sách khách mời.</p>
      <p style="margin:0 0 18px"><a href="${esc(link)}" style="display:inline-block;background:#0b6fa4;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:700">Mở thiệp</a></p>
      <p style="margin:0;color:#52697a;font-size:13px">Đăng nhập bằng đúng email này (${esc(email)}), chưa có tài khoản cũng được. Nếu bạn không quen người mời, hãy bỏ qua email này.</p></div>`;
    await sendMail(email, `${who} mời bạn cùng quản lý ${title}`.replace(/\s+/g, " "), html, text);
    emailed = true;
  } catch (e) {
    console.error("[invites] member mail failed:", (e as Error).message);
  }
  return ok({ ...(await snapshot(id, role, user.email)), emailed });
}
