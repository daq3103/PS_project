FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install

FROM node:22-alpine AS builder
WORKDIR /app
ARG PUBLIC_MEDIA_BASE_URL
ARG R2_ACCOUNT_ID
ARG S3_ENDPOINT_URL
ENV PUBLIC_MEDIA_BASE_URL=$PUBLIC_MEDIA_BASE_URL R2_ACCOUNT_ID=$R2_ACCOUNT_ID S3_ENDPOINT_URL=$S3_ENDPOINT_URL
ARG SITE_URL
ARG SEO_ALLOW_INDEXING=false
ARG INTERNAL_API_URL=http://localhost:8000
ENV SITE_URL=$SITE_URL SEO_ALLOW_INDEXING=$SEO_ALLOW_INDEXING INTERNAL_API_URL=$INTERNAL_API_URL
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    TZ=Asia/Ho_Chi_Minh \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN apk add --no-cache tzdata \
    && cp /usr/share/zoneinfo/Asia/Ho_Chi_Minh /etc/localtime \
    && echo Asia/Ho_Chi_Minh > /etc/timezone

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

RUN chown -R node:node /app/.next
USER node

EXPOSE 3000
CMD ["node", "server.js"]
