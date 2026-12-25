"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import InviteMembers from "./InviteMembers";

export default function MembersButton({ inviteId, title, className }: { inviteId: string; title: string; className: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} title="Mời người khác cùng quản lý thiệp và khách mời">
        Cùng quản lý
      </button>
      {/* In <body>: a dashboard card moves on hover (transform), which would trap and clip the dialog. */}
      {open && createPortal(<InviteMembers inviteId={inviteId} title={title} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}
