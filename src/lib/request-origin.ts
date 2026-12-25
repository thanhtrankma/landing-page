// Self-hosted behind Caddy, request.url is http(s)://localhost:<port>/…: Next builds it from its own listening
// address, not from the Host header (Vercel used to fill in the real one). The address the visitor actually
// used comes from the proxy headers (Caddy passes Host through and sets X-Forwarded-Host/-Proto).
export function publicOrigin(request: Request): string {
  const h = request.headers;
  const own = new URL(request.url);
  const host = h.get("x-forwarded-host")?.split(",")[0]?.trim() || h.get("host")?.trim();
  if (!host) return own.origin;
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() || own.protocol.replace(/:$/, "");
  return `${proto === "https" ? "https" : "http"}://${host}`;
}
