import type { Metadata } from "next";
import Link from "next/link";
import AppBar from "@/components/account/AppBar";
import Dashboard from "@/components/account/Dashboard";
import SwitchAccount from "@/components/account/SwitchAccount";
import { requireUser } from "@/lib/account/server";
import { listMyInvites, pageRole } from "@/lib/invites/access";
import { isUuid } from "@/lib/invites/server";
import { inviteTitle, splitPhoto } from "@/lib/invites/types";

export const metadata: Metadata = { title: "Thiệp của tôi | SuperLanding" };

const TOOL = "/cong-cu/thiep-cuoi-online";

// ?moi=<id> is the link in a "cùng quản lý" invitation: after login it says which card they were invited to,
// or that they used another email than the invited one (without revealing anything about the card).
export default async function MyInvitesPage({ searchParams }: PageProps<"/cong-cu/thiep-cuoi-online/quan-ly">) {
  const { moi } = await searchParams;
  const invitedTo = typeof moi === "string" && isUuid(moi) ? moi : null;
  const here = `${TOOL}/quan-ly${invitedTo ? `?moi=${invitedTo}` : ""}`;
  const user = await requireUser(here);
  const role = invitedTo ? (await pageRole(invitedTo)).role : null;
  const invites = await listMyInvites(user).catch(() => []);
  const joined = role === "editor" ? invites.find((i) => i.id === invitedTo) : undefined;
  return (
    <div className="tl">
      <AppBar user={user} />
      <main className="tl-main">
        <div className="tl-head">
          <div>
            <h1>Thiệp của tôi</h1>
            <p>Sửa thiệp, quản lý khách mời và xem ai đã xác nhận tham dự.</p>
          </div>
        </div>
        {joined && (
          <div className="db-invited">
            <p>
              Bạn được mời cùng quản lý <b>{inviteTitle(joined.data)}</b>. Bạn sửa được thiệp và quản lý được danh sách khách mời.
            </p>
            <Link className="ce-btn sm primary" href={`${TOOL}/khach-moi/${joined.id}`}>
              Quản lý khách mời
            </Link>
            <Link className="ce-btn sm" href={`${TOOL}/sua/${joined.id}`}>
              Sửa thiệp
            </Link>
          </div>
        )}
        {invitedTo && !role && (
          <div className="db-invited warn">
            <p>
              Tài khoản <b>{user.email}</b> chưa mở được thiệp này. Hãy đăng nhập bằng đúng email đã nhận lời mời, hoặc nhờ chủ thiệp mời lại bằng email này.
            </p>
            <SwitchAccount next={here} />
          </div>
        )}
        <Dashboard
          items={invites.map((i) => ({
            id: i.id,
            slug: i.slug,
            title: inviteTitle(i.data),
            theme: i.data.theme,
            cover: splitPhoto(i.data.cover).src,
            status: i.status,
            published: i.published,
            role: i.role === "token" ? "owner" : i.role,
            updatedAt: i.updatedAt,
            viewCount: i.viewCount,
            date: i.data.date,
          }))}
        />
      </main>
    </div>
  );
}
