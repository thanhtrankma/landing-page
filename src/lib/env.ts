import "server-only";

// All server-side configuration lives here so a missing value fails in one obvious place.
export const env = {
  adminPassword: process.env.ADMIN_PASSWORD ?? "",
  sessionSecret: process.env.ADMIN_SESSION_SECRET ?? "",
  telegramToken: process.env.TELEGRAM_BOT_TOKEN ?? "",
  telegramChatId: process.env.TELEGRAM_CHAT_ID ?? "",
  // Images uploaded from the admin: written to MEDIA_DIR/<bucket>/<key> and served at /media/<bucket>/<key>.
  mediaDir: process.env.MEDIA_DIR || ".data/media",
  // Cloudflare R2 for user uploads (wedding cards: photos and short videos).
  r2AccountId: process.env.R2_ACCOUNT_ID ?? "",
  r2AccessKeyId: process.env.R2_ACCESS_KEY_ID ?? "",
  r2SecretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "",
  r2Bucket: process.env.R2_BUCKET ?? "",
  r2PublicUrl: (process.env.R2_PUBLIC_URL ?? "").replace(/\/+$/, ""),
  // Visitor accounts for the online invitation tool.
  userSessionSecret: process.env.USER_SESSION_SECRET || (process.env.ADMIN_SESSION_SECRET ? `${process.env.ADMIN_SESSION_SECRET}:users` : ""),
  resendKey: process.env.RESEND_API_KEY ?? "",
  mailFrom: process.env.MAIL_FROM || "SuperLanding <no-reply@superlanding.vn>",
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
};

export const r2Configured = () => Boolean(env.r2AccountId && env.r2AccessKeyId && env.r2SecretAccessKey && env.r2Bucket && env.r2PublicUrl);
export const googleConfigured = () => Boolean(env.googleClientId && env.googleClientSecret);
export const authConfigured = () => env.adminPassword.length >= 8 && env.sessionSecret.length >= 24;
