"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api, type SiteThemeDto } from "@/lib/api-client";
import {
  DEFAULT_SEASONAL_KEY,
  DEFAULT_THEME_KEY,
  isValidSeasonalKey,
  isValidThemeKey,
} from "@/lib/themes";

export function ThemeSync({
  initialStorefrontTheme,
  initialAdminTheme,
  initialSeasonalTheme = DEFAULT_SEASONAL_KEY,
}: {
  initialStorefrontTheme: string;
  initialAdminTheme: string;
  initialSeasonalTheme?: string;
}) {
  const pathname = usePathname();
  const [themes, setThemes] = useState<SiteThemeDto>({
    storefront_theme: isValidThemeKey(initialStorefrontTheme)
      ? initialStorefrontTheme
      : DEFAULT_THEME_KEY,
    admin_theme: isValidThemeKey(initialAdminTheme)
      ? initialAdminTheme
      : DEFAULT_THEME_KEY,
    seasonal_theme: isValidSeasonalKey(initialSeasonalTheme)
      ? initialSeasonalTheme
      : DEFAULT_SEASONAL_KEY,
  });

  useEffect(() => {
    let active = true;
    api
      .getThemeSettings(true)
      .then((fresh) => {
        if (!active) return;
        const normalized: SiteThemeDto = {
          storefront_theme: isValidThemeKey(fresh.storefront_theme)
            ? fresh.storefront_theme
            : DEFAULT_THEME_KEY,
          admin_theme: isValidThemeKey(fresh.admin_theme)
            ? fresh.admin_theme
            : DEFAULT_THEME_KEY,
          seasonal_theme: isValidSeasonalKey(fresh.seasonal_theme)
            ? fresh.seasonal_theme
            : DEFAULT_SEASONAL_KEY,
          seasonal_banner_text: fresh.seasonal_banner_text ?? null,
          seasonal_banner_href: fresh.seasonal_banner_href ?? null,
        };
        setThemes(normalized);
        window.dispatchEvent(new CustomEvent("pethome:theme", { detail: normalized }));
      })
      .catch(() => {
        /* keep SSR initial theme */
      });

    const onThemeEvent = (event: Event) => {
      const custom = event as CustomEvent<SiteThemeDto>;
      if (!custom.detail) return;
      setThemes({
        storefront_theme: isValidThemeKey(custom.detail.storefront_theme)
          ? custom.detail.storefront_theme
          : DEFAULT_THEME_KEY,
        admin_theme: isValidThemeKey(custom.detail.admin_theme)
          ? custom.detail.admin_theme
          : DEFAULT_THEME_KEY,
        seasonal_theme: isValidSeasonalKey(custom.detail.seasonal_theme)
          ? custom.detail.seasonal_theme
          : DEFAULT_SEASONAL_KEY,
        seasonal_banner_text: custom.detail.seasonal_banner_text ?? null,
        seasonal_banner_href: custom.detail.seasonal_banner_href ?? null,
      });
    };
    window.addEventListener("pethome:theme", onThemeEvent);
    return () => {
      active = false;
      window.removeEventListener("pethome:theme", onThemeEvent);
    };
  }, []);

  useEffect(() => {
    const isAdmin = pathname?.startsWith("/admin");
    const activeTheme = isAdmin ? themes.admin_theme : themes.storefront_theme;
    document.documentElement.dataset.theme = isValidThemeKey(activeTheme)
      ? activeTheme
      : DEFAULT_THEME_KEY;
    document.documentElement.dataset.seasonal = isAdmin
      ? "none"
      : isValidSeasonalKey(themes.seasonal_theme)
        ? themes.seasonal_theme
        : DEFAULT_SEASONAL_KEY;
  }, [pathname, themes]);

  return null;
}
