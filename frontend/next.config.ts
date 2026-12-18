import type { NextConfig } from "next";

const mediaOrigin = process.env.PUBLIC_MEDIA_BASE_URL ? new URL(process.env.PUBLIC_MEDIA_BASE_URL).origin : "";

const r2UploadOrigin = process.env.S3_ENDPOINT_URL
  ? new URL(process.env.S3_ENDPOINT_URL).origin
  : process.env.R2_ACCOUNT_ID ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : "";

const nextConfig: NextConfig = {
  output: "standalone",
  images: { remotePatterns: mediaOrigin ? [{ protocol: new URL(mediaOrigin).protocol.slice(0, -1) as "https" | "http", hostname: new URL(mediaOrigin).hostname, port: new URL(mediaOrigin).port }] : [] },
  experimental: {
    cpus: Math.max(1, Number(process.env.NEXT_BUILD_CPUS ?? "2")),
    webpackMemoryOptimizations: true,
  },
  async redirects() { return [{source:"/cuu-ho/:path*",destination:"/tram-cuu-ho/:path*",permanent:true}]; },
  async headers() {
    return [
      {source: "/search", headers: [{key: "X-Robots-Tag", value: "noindex, nofollow"}]},
      {source: "/catalog-filter/:path*", headers: [{key: "X-Robots-Tag", value: "noindex, nofollow"}]},
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; " +
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com https://accounts.google.com https://www.googletagmanager.com https://connect.facebook.net; " +
              "style-src 'self' 'unsafe-inline' https://accounts.google.com; " +
              `img-src 'self' data: https: ${mediaOrigin}; ` +
              `media-src 'self' ${mediaOrigin}; ` +
              "font-src 'self'; " +
              `connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://www.facebook.com https://connect.facebook.net https://challenges.cloudflare.com https://accounts.google.com ${r2UploadOrigin}; ` +
              "frame-src https://challenges.cloudflare.com https://accounts.google.com; " +
              "frame-ancestors 'none'; " +
              "upgrade-insecure-requests",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
