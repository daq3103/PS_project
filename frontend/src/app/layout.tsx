import { DEFAULT_OG_IMAGE, indexingEnabled, siteOrigin } from "@/lib/seo";
import { BRAND } from "@/lib/brand";
import type { Metadata } from "next";
import { Be_Vietnam_Pro, Fraunces } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";
import { NotificationCenter } from "@/components/NotificationCenter";
import { ThemeSync } from "@/components/ThemeSync";
import { api } from "@/lib/api-client";
import { DEFAULT_THEME_KEY, isValidThemeKey } from "@/lib/themes";

const outfit = Be_Vietnam_Pro({
  subsets: ["latin", "latin-ext", "vietnamese"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const fraunces = Fraunces({
  subsets: ["latin", "latin-ext", "vietnamese"],
  variable: "--font-display",
  display: "swap",
});

export const revalidate = 60;

export function generateMetadata(): Metadata {
  return {
    title: {
      default: `${BRAND.name} (Gấu Mèo Shop) — Phụ kiện thú cưng & Trạm cứu hộ`,
      template: `%s | ${BRAND.name}`,
    },
    applicationName: BRAND.name,
    description: BRAND.description,
    metadataBase: new URL(siteOrigin() || "http://localhost:3000"),
    openGraph: {
      siteName: `${BRAND.name} — Gấu Mèo Shop`,
      locale: "vi_VN",
      type: "website",
      images: [{ url: DEFAULT_OG_IMAGE }],
    },
    twitter: {
      card: "summary_large_image",
      images: [DEFAULT_OG_IMAGE],
    },
    icons: {
      icon: [{ url: "/brand/brand-mark.png", type: "image/png" }],
      apple: [{ url: "/brand/brand-mark.png", type: "image/png" }],
    },
    robots: indexingEnabled() ? { index: true, follow: true } : { index: false, follow: false },
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const theme = await api
    .getThemeSettings()
    .catch(() => ({
      storefront_theme: DEFAULT_THEME_KEY,
      admin_theme: DEFAULT_THEME_KEY,
      seasonal_theme: "none",
    }));
  const storefrontTheme = isValidThemeKey(theme.storefront_theme)
    ? theme.storefront_theme
    : DEFAULT_THEME_KEY;
  const adminTheme = isValidThemeKey(theme.admin_theme)
    ? theme.admin_theme
    : DEFAULT_THEME_KEY;
  const seasonalTheme = theme.seasonal_theme ?? "none";

  return (
    <html
      lang="vi"
      data-theme={storefrontTheme}
      data-seasonal={seasonalTheme}
      className={`${outfit.variable} ${fraunces.variable}`}
    >
      <body className="flex min-h-screen flex-col font-sans antialiased">
        <ThemeSync
          initialStorefrontTheme={storefrontTheme}
          initialAdminTheme={adminTheme}
          initialSeasonalTheme={seasonalTheme}
        />
        {children}
        <NotificationCenter />
      </body>
    </html>
  );
}
