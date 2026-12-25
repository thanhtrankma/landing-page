"use client";

import { useRouter } from "next/navigation";

/** Logs out and goes back to the login page, to come in with another email. */
export default function SwitchAccount({ next }: { next: string }) {
  const router = useRouter();
  const go = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push(`/dang-nhap?next=${encodeURIComponent(next)}`);
    router.refresh();
  };
  return (
    <button type="button" className="ce-btn sm primary" onClick={go}>
      Đăng nhập email khác
    </button>
  );
}
