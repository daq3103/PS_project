import type { ReactNode } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import { ContactWidget } from "@/components/ContactWidget";
import { SiteFooter } from "@/components/SiteFooter";
import { SeasonalDecor } from "@/components/SeasonalDecor";
import { api } from "@/lib/api-client";
import { DEFAULT_SEASONAL_KEY } from "@/lib/themes";

export default async function StorefrontLayout({ children }: { children: ReactNode }) {
  const theme = await api
    .getThemeSettings()
    .catch(() => ({
      storefront_theme: "forest",
      admin_theme: "forest",
      seasonal_theme: DEFAULT_SEASONAL_KEY,
      seasonal_banner_text: null,
      seasonal_banner_href: null,
    }));

  const seasonalTheme = theme.seasonal_theme ?? DEFAULT_SEASONAL_KEY;

  return (
    <>
      <SeasonalDecor initialSeasonalTheme={seasonalTheme} />
      <AnalyticsTracker />
      <SiteHeader
        initialSeasonalTheme={seasonalTheme}
        initialBannerText={theme.seasonal_banner_text ?? null}
        initialBannerHref={theme.seasonal_banner_href ?? null}
      />
      <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:px-6 md:py-10">
        {children}
      </main>
      <div className="relative z-10">
        <SiteFooter />
      </div>
      <ContactWidget />
    </>
  );
}
