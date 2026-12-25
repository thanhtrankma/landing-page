# Next.js (output: standalone) – chạy trên VPS 165.99.17.33 sau Caddy của task-manager.
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# npm bỏ qua im lặng gói tuỳ chọn tải hỏng; thiếu trình biên dịch musl của Next thì build lỗi, mà lớp thiếu lại nằm
# trong cache. Vì vậy: kiểm tra, cài lại một lần, vẫn thiếu thì dừng ở đây.
RUN ok() { ls -d node_modules/@next/swc-linux-*-musl node_modules/@img/sharp-libvips-linuxmusl-* >/dev/null; }; \
    npm ci --no-audit --no-fund && { ok || { npm ci --no-audit --no-fund && ok; }; }

FROM node:24-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# deploy/.env chỉ có mặt lúc build (bí mật BuildKit, không nằm lại trong lớp image nào): Next tự đọc
# .env.production để gắn NEXT_PUBLIC_*. Build không cần CSDL (các trang đọc dữ liệu dựng theo từng request).
RUN --mount=type=secret,id=dotenv,target=/app/.env.production \
    npm run build && rm -f .next/standalone/.env*

FROM node:24-alpine AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S -g 1001 nextjs && adduser -S -u 1001 -G nextjs nextjs
COPY --from=build --chown=nextjs:nextjs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nextjs /app/.next/static ./.next/static
COPY --from=build --chown=nextjs:nextjs /app/public ./public
RUN mkdir -p .next/cache && chown nextjs:nextjs .next .next/cache
USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/ >/dev/null || exit 1
CMD ["node", "server.js"]
