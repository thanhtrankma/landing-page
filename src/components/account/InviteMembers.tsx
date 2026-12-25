"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Modal } from "@/components/cards/ui";
import "./members.css";

// "Người cùng quản lý": invite family or friends by email to edit the card and its guest list together.
// Only the owner invites and removes people; an invited person can leave.

type Member = { id: string; email: string; name: string; joined: boolean };
type Data = { members: Member[]; owner: { email: string; name: string } | null; role: "owner" | "editor"; me: string };
const HOME = "/cong-cu/thiep-cuoi-online/quan-ly";

export default function InviteMembers({ inviteId, title, onClose }: { inviteId: string; title: string; onClose: () => void }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ m: string; err?: boolean } | null>(null);
  /** The email whose ready-to-send message is shown. */
  const [sendTo, setSendTo] = useState<string | null>(null);
  const url = `/api/invites/${inviteId}/members`;

  useEffect(() => {
    let live = true;
    fetch(url, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || "Không tải được danh sách.");
        if (live) setData(json as Data);
      })
      .catch((e: Error) => live && setNote({ m: e.message, err: true }));
    return () => {
      live = false;
    };
  }, [url]);

  const send = async (body: object) => {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thực hiện được, vui lòng thử lại.");
      if (json.members) setData(json as Data);
      return json as { emailed?: boolean };
    } catch (e) {
      setNote({ m: (e as Error).message, err: true });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    const to = email.trim().toLowerCase();
    const r = await send({ email: to });
    if (!r) return;
    setEmail("");
    setSendTo(to);
    setNote({ m: r.emailed ? `Đã mời và gửi email cho ${to}.` : `Đã thêm ${to}, nhưng chưa gửi được email. Hãy gửi lời mời bên dưới cho họ.` });
  };
  const remove = async (m: Member) => {
    if (!window.confirm(`Bớt ${m.name || m.email}? Họ sẽ không sửa được thiệp và danh sách khách mời nữa.`)) return;
    if (!(await send({ remove: m.id }))) return;
    if (sendTo === m.email) setSendTo(null);
    setNote({ m: `Đã bớt ${m.name || m.email}.` });
  };
  const leave = async () => {
    if (!window.confirm("Thôi cùng quản lý thiệp này? Bạn sẽ không mở được nữa cho tới khi chủ thiệp mời lại.")) return;
    if (!(await send({ leave: true }))) return;
    onClose();
    router.push(HOME);
    router.refresh();
  };

  const message = (to: string) => `Mời bạn cùng quản lý ${title} trên SuperLanding (sửa thiệp, quản lý khách mời).\n1. Mở link: ${window.location.origin}${HOME}?moi=${inviteId}\n2. Đăng nhập bằng email ${to}`;
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNote({ m: "Đã sao chép lời mời, dán vào Zalo hoặc Messenger để gửi." });
    } catch {
      setNote({ m: "Không sao chép được, hãy bôi đen và sao chép thủ công.", err: true });
    }
  };

  const owner = data?.role === "owner";
  const you = (e: string) => (e === data?.me ? " (bạn)" : "");
  return (
    <Modal title="Người cùng quản lý" onClose={onClose}>
      <p>Mời người nhà hoặc bạn bè cùng sửa thiệp, thêm khách mời và xem ai xác nhận tham dự.</p>

      {owner && (
        <form className="im-form" onSubmit={invite}>
          <label htmlFor="im-email">Email người được mời</label>
          <div>
            <input id="im-email" type="email" required autoComplete="off" placeholder="email@vidu.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button type="submit" className="ce-btn primary" disabled={busy || !email.trim()}>
              {busy ? "Đang xử lý…" : "Mời"}
            </button>
          </div>
          <small>Họ đăng nhập bằng đúng email này, chưa có tài khoản cũng được.</small>
        </form>
      )}

      {note && (
        <p className={`im-note ${note.err ? "err" : ""}`} role="status">
          {note.m}
        </p>
      )}

      {owner && sendTo && (
        <div className="im-send">
          <b>Lời mời cho {sendTo}</b>
          <pre>{message(sendTo)}</pre>
          <div>
            <button type="button" className="ce-btn sm primary" onClick={() => copy(message(sendTo))}>
              Sao chép lời mời
            </button>
            {"share" in navigator && (
              <button type="button" className="ce-btn sm" onClick={() => navigator.share({ text: message(sendTo) }).catch(() => {})}>
                Chia sẻ…
              </button>
            )}
          </div>
        </div>
      )}

      {data ? (
        <ul className="im-list">
          {data.owner && (
            <li>
              <span>
                <b>{(data.owner.name || data.owner.email) + you(data.owner.email)}</b>
                {data.owner.name && <small>{data.owner.email}</small>}
              </span>
              <em>Chủ thiệp</em>
            </li>
          )}
          {data.members.map((m) => (
            <li key={m.id}>
              <span>
                <b>{(m.name || m.email) + you(m.email)}</b>
                {m.name && <small>{m.email}</small>}
              </span>
              <em className={m.joined ? "in" : "wait"}>{m.joined ? "Đã tham gia" : "Chưa vào"}</em>
              {owner && !m.joined && (
                <button type="button" className="ce-btn sm ghost" onClick={() => setSendTo(m.email)}>
                  Lời mời
                </button>
              )}
              {owner && (
                <button type="button" className="ce-btn sm ghost danger" disabled={busy} onClick={() => remove(m)} aria-label={`Bớt ${m.email}`}>
                  Bớt
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        !note && <p className="ce-hint">Đang tải…</p>
      )}

      {data?.role === "editor" && (
        <div className="im-leave">
          <small>Chỉ chủ thiệp mới mời thêm hoặc bớt người được.</small>
          <button type="button" className="ce-btn sm ghost danger" disabled={busy} onClick={leave}>
            Rời thiệp này
          </button>
        </div>
      )}
    </Modal>
  );
}
