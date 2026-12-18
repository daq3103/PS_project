"use client";

import { useEffect, useState } from "react";
import { api, type UserDto } from "@/lib/api-client";
import { formatUserRoleLabel } from "@/lib/admin-navigation";
import {
  DEFAULT_SEASONAL_KEY,
  DEFAULT_THEME_KEY,
  SEASONAL_THEMES,
  SITE_THEMES,
  isValidSeasonalKey,
  isValidThemeKey,
  type SeasonalKey,
  type ThemeKey,
} from "@/lib/themes";

export default function AdminSettingsPage() {
  const [user, setUser] = useState<UserDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [enroll, setEnroll] = useState<{ secret: string; provisioning_uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [storefrontTheme, setStorefrontTheme] = useState<ThemeKey>(DEFAULT_THEME_KEY);
  const [adminTheme, setAdminTheme] = useState<ThemeKey>(DEFAULT_THEME_KEY);
  const [seasonalTheme, setSeasonalTheme] = useState<SeasonalKey>(DEFAULT_SEASONAL_KEY);
  const [bannerText, setBannerText] = useState("");
  const [bannerHref, setBannerHref] = useState("");
  const [themeSaving, setThemeSaving] = useState(false);
  const [themeError, setThemeError] = useState("");
  const [themeMessage, setThemeMessage] = useState("");

  useEffect(() => {
    Promise.all([
      api.me(),
      api.getThemeSettings(true).catch(() => ({
        storefront_theme: DEFAULT_THEME_KEY,
        admin_theme: DEFAULT_THEME_KEY,
        seasonal_theme: DEFAULT_SEASONAL_KEY,
        seasonal_banner_text: null,
        seasonal_banner_href: null,
      })),
    ])
      .then(([meRes, themeRes]) => {
        setUser(meRes.user);
        setTotpEnabled(meRes.user?.totp_enabled === true);
        setStorefrontTheme(
          isValidThemeKey(themeRes.storefront_theme)
            ? themeRes.storefront_theme
            : DEFAULT_THEME_KEY,
        );
        setAdminTheme(
          isValidThemeKey(themeRes.admin_theme)
            ? themeRes.admin_theme
            : DEFAULT_THEME_KEY,
        );
        setSeasonalTheme(
          isValidSeasonalKey(themeRes.seasonal_theme)
            ? themeRes.seasonal_theme
            : DEFAULT_SEASONAL_KEY,
        );
        setBannerText(themeRes.seasonal_banner_text ?? "");
        setBannerHref(themeRes.seasonal_banner_href ?? "");
      })
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  async function saveThemes() {
    setThemeSaving(true);
    setThemeError("");
    setThemeMessage("");
    const cleanedHref = bannerHref.trim();
    if (cleanedHref && (!cleanedHref.startsWith("/") || cleanedHref.startsWith("//"))) {
      setThemeError("Đường dẫn thông báo cần bắt đầu bằng dấu / (ví dụ: /shop).");
      setThemeSaving(false);
      return;
    }
    try {
      const saved = await api.adminSaveThemeSettings({
        storefront_theme: storefrontTheme,
        admin_theme: adminTheme,
        seasonal_theme: seasonalTheme,
        seasonal_banner_text: bannerText.trim() || null,
        seasonal_banner_href: cleanedHref || null,
      });
      setBannerText(saved.seasonal_banner_text ?? "");
      setBannerHref(saved.seasonal_banner_href ?? "");
      window.dispatchEvent(new CustomEvent("pethome:theme", { detail: saved }));
      setThemeMessage("Đã lưu màu chủ đạo & trang trí giao diện cho Website và Admin.");
    } catch (e) {
      setThemeError(e instanceof Error ? e.message : "Không lưu được cấu hình giao diện.");
    } finally {
      setThemeSaving(false);
    }
  }

  async function startEnroll() {
    setError("");
    setMessage("");
    try {
      const data = await api.adminTotpEnroll();
      setEnroll({ secret: data.secret, provisioning_uri: data.provisioning_uri });
      setTotpEnabled(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể thiết lập bảo mật");
    }
  }

  async function verifyCode() {
    setError("");
    setMessage("");
    try {
      const res = await api.adminTotpVerify(code.trim());
      if (res.totp_enabled) {
        setTotpEnabled(true);
        setEnroll(null);
        setCode("");
        setMessage("Xác minh hai bước đã được kích hoạt.");
        window.setTimeout(() => window.location.assign("/admin"), 600);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Mã không đúng");
    }
  }

  const selectedSeasonMeta =
    SEASONAL_THEMES.find((s) => s.key === seasonalTheme) ?? SEASONAL_THEMES[0];
  const selectedStorefrontMeta =
    SITE_THEMES.find((t) => t.key === storefrontTheme) ?? SITE_THEMES[0];

  return (
    <div>
      <h1 className="font-display text-3xl text-forest">Cài đặt &amp; giao diện</h1>
      <p className="mt-1 text-sm text-ink-muted">
        Tuỳ chỉnh màu chủ đạo Website / Admin, trang trí nền dịp lễ, thông tin tài khoản và xác minh hai bước.
      </p>

      {loading && <p className="mt-6 text-ink-muted">Đang tải…</p>}

      {user && (
        <div className="mt-6 max-w-3xl space-y-6">
          {user.role === "owner" && (
            <section className="space-y-6 rounded-sm border border-line bg-surface p-5">
              <div>
                <h2 className="font-display text-xl text-forest">Màu chủ đạo &amp; trang trí giao diện</h2>
                <p className="mt-1 text-sm text-ink-muted">
                  Chọn bảng màu riêng cho Website và Admin, kèm hiệu ứng trang trí 2 bên lề theo dịp lễ (chỉ hiển thị ngoài trang bán hàng, không cản thao tác).
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-semibold text-ink">1. Màu chủ đạo Website (Trang bán hàng)</p>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {SITE_THEMES.map((t) => {
                    const active = storefrontTheme === t.key;
                    return (
                      <button
                        key={`sf-${t.key}`}
                        type="button"
                        onClick={() => {
                          setStorefrontTheme(t.key);
                          setThemeMessage("");
                        }}
                        aria-pressed={active}
                        className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                          active
                            ? "border-forest bg-forest/5 ring-1 ring-forest"
                            : "border-line bg-paper/60 hover:border-forest/50"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-black/10 shadow-sm"
                          style={{ background: `linear-gradient(135deg, ${t.primary} 65%, ${t.accent} 100%)` }}
                        >
                          {active && <span className="text-xs font-bold text-white">✓</span>}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-ink">{t.name}</span>
                          <span className="block text-xs text-ink-muted">{t.note}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-semibold text-ink">2. Màu chủ đạo Trang quản trị (Admin)</p>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {SITE_THEMES.map((t) => {
                    const active = adminTheme === t.key;
                    return (
                      <button
                        key={`ad-${t.key}`}
                        type="button"
                        onClick={() => {
                          setAdminTheme(t.key);
                          setThemeMessage("");
                          document.documentElement.dataset.theme = t.key;
                        }}
                        aria-pressed={active}
                        className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                          active
                            ? "border-forest bg-forest/5 ring-1 ring-forest"
                            : "border-line bg-paper/60 hover:border-forest/50"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-black/10 shadow-sm"
                          style={{ background: `linear-gradient(135deg, ${t.primary} 65%, ${t.accent} 100%)` }}
                        >
                          {active && <span className="text-xs font-bold text-white">✓</span>}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-ink">{t.name}</span>
                          <span className="block text-xs text-ink-muted">{t.note}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3 border-t border-line/70 pt-5">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    3. Trang trí nền &amp; hiệu ứng dịp lễ (Website)
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Hiển thị họa tiết 2 bên lề trên máy tính và hiệu ứng rơi nhẹ nhàng (tự tắt trên thiết bị giảm chuyển động).
                  </p>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {SEASONAL_THEMES.map((s) => {
                    const active = seasonalTheme === s.key;
                    return (
                      <button
                        key={`season-${s.key}`}
                        type="button"
                        onClick={() => {
                          setSeasonalTheme(s.key);
                          setThemeMessage("");
                        }}
                        aria-pressed={active}
                        className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                          active
                            ? "border-forest bg-forest/5 ring-1 ring-forest"
                            : "border-line bg-paper/60 hover:border-forest/50"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-black/10 text-lg shadow-sm"
                          style={{ backgroundColor: s.bgTint }}
                        >
                          {s.icon}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-ink">{s.name}</span>
                          <span className="block text-xs text-ink-muted">{s.note}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Live miniature preview of storefront seasonal look */}
                <SeasonalPreviewCard
                  season={seasonalTheme}
                  primaryColor={selectedStorefrontMeta.primary}
                  paperColor={selectedStorefrontMeta.paper}
                  bannerText={bannerText}
                  seasonIcon={selectedSeasonMeta.icon}
                />

                <div className="grid gap-3 pt-1 sm:grid-cols-2">
                  <label className="block text-sm sm:col-span-2">
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-ink-muted">Thanh thông báo trên cùng Website (tuỳ chọn)</span>
                      {selectedSeasonMeta.suggestedBannerText && (
                        <button
                          type="button"
                          onClick={() => {
                            setBannerText(selectedSeasonMeta.suggestedBannerText);
                            if (!bannerHref.trim()) {
                              setBannerHref(selectedSeasonMeta.suggestedBannerHref);
                            }
                            setThemeMessage("");
                          }}
                          className="text-xs font-medium text-forest hover:underline"
                        >
                          + Điền gợi ý {selectedSeasonMeta.name}
                        </button>
                      )}
                    </span>
                    <input
                      type="text"
                      maxLength={200}
                      value={bannerText}
                      onChange={(e) => {
                        setBannerText(e.target.value);
                        setThemeMessage("");
                      }}
                      placeholder="VD: Giáng sinh an lành — Freeship đơn từ 299k (để trống nếu không hiện)"
                      className="mt-1 block w-full rounded-sm border border-line bg-paper px-3 py-1.5 text-sm"
                    />
                  </label>
                  <label className="block text-sm sm:col-span-2">
                    <span className="text-ink-muted">Đường dẫn khi bấm vào thông báo (tuỳ chọn)</span>
                    <input
                      type="text"
                      maxLength={300}
                      value={bannerHref}
                      onChange={(e) => {
                        setBannerHref(e.target.value);
                        setThemeMessage("");
                      }}
                      placeholder="VD: /shop hoặc /promotions"
                      className="mt-1 block w-full rounded-sm border border-line bg-paper px-3 py-1.5 text-sm"
                    />
                  </label>
                </div>
              </div>

              {themeError && <p role="alert" className="text-sm text-danger">{themeError}</p>}
              {themeMessage && <p role="status" className="text-sm text-forest">{themeMessage}</p>}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={themeSaving}
                  onClick={() => void saveThemes()}
                  className="rounded-full bg-forest px-5 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
                >
                  {themeSaving ? "Đang lưu…" : "Lưu giao diện"}
                </button>
                <button
                  type="button"
                  disabled={themeSaving}
                  onClick={() => {
                    setAdminTheme(storefrontTheme);
                    setThemeMessage("");
                    document.documentElement.dataset.theme = storefrontTheme;
                  }}
                  className="rounded-full border border-line px-4 py-2 text-sm text-ink-muted hover:border-forest hover:text-forest"
                >
                  Dùng cùng màu cho cả Web &amp; Admin
                </button>
              </div>
            </section>
          )}

          <div className="max-w-xl space-y-6">
            <div className="rounded-sm border border-line bg-surface p-4">
              <h2 className="font-display text-xl text-forest">Thông tin tài khoản</h2>
              <div className="mt-3 space-y-2 text-sm">
                <p>
                  <span className="text-ink-muted">Họ tên:</span> {user.full_name}
                </p>
                <p>
                  <span className="text-ink-muted">Email:</span> {user.email ?? "—"}
                </p>
                <p>
                  <span className="text-ink-muted">SĐT:</span> {user.phone ?? "—"}
                </p>
                <p>
                  <span className="text-ink-muted">Vai trò:</span>{" "}
                  <span className="rounded-full bg-forest/10 px-2 py-0.5 font-medium text-forest">
                    {formatUserRoleLabel(user)}
                  </span>
                </p>
              </div>
            </div>

            {user.role === "owner" ? (
              <div className="rounded-sm border border-line bg-surface p-4">
                <h2 className="font-display text-xl text-forest">Xác minh hai bước</h2>
                <p className="mt-1 text-sm text-ink-muted">
                  Quản trị viên xác minh một lần khi đăng nhập. Các thao tác sau đó không hỏi lại mã trong cùng phiên.
                </p>

                {error && <p className="mt-3 text-sm text-danger">{error}</p>}
                {message && <p className="mt-3 text-sm text-forest">{message}</p>}

                {!enroll && !totpEnabled && (
                  <button
                    type="button"
                    onClick={() => void startEnroll()}
                    className="mt-4 rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep"
                  >
                    Thiết lập xác minh hai bước
                  </button>
                )}

                {enroll && !totpEnabled && (
                  <div className="mt-4 space-y-3">
                    <p className="text-sm">Thêm khóa này vào ứng dụng xác thực, chẳng hạn Google Authenticator:</p>
                    <code className="block break-all rounded-sm bg-ink/5 p-2 font-mono text-sm">
                      {enroll.secret}
                    </code>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                      placeholder="Nhập mã 6 số"
                      className="block w-40 rounded-sm border border-line bg-paper px-3 py-2 text-center font-mono tracking-widest"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void verifyCode()}
                        disabled={code.length !== 6}
                        className="rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
                      >
                        Xác nhận
                      </button>
                      <button
                        type="button"
                        onClick={() => setEnroll(null)}
                        className="rounded-full border border-line px-4 py-2 text-sm text-ink-muted hover:border-forest hover:text-forest"
                      >
                        Huỷ
                      </button>
                    </div>
                  </div>
                )}

                {totpEnabled && (
                  <p className="mt-4 text-sm text-forest">Xác minh hai bước đã bật cho tài khoản này.</p>
                )}
              </div>
            ) : (
              <p className="rounded-sm border border-line bg-surface p-4 text-sm text-ink-muted">
                Tài khoản quản lý thao tác theo quyền được cấp và không cần thiết lập mã xác thực hai bước.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SeasonalPreviewCard({
  season,
  primaryColor,
  paperColor,
  bannerText,
  seasonIcon,
}: {
  season: SeasonalKey;
  primaryColor: string;
  paperColor: string;
  bannerText: string;
  seasonIcon: string;
}) {
  const bannerBg =
    season === "noel"
      ? "#9e241b"
      : season === "tet"
        ? "#b91c1c"
        : season === "mid_autumn"
          ? "#1e293b"
          : primaryColor;

  return (
    <div
      className="relative overflow-hidden rounded-xl border border-line p-3"
      style={{ backgroundColor: paperColor }}
    >
      <p className="mb-2 text-[11px] font-medium text-ink-muted">
        Xem trước bố cục trang bán hàng ({SEASONAL_THEMES.find((s) => s.key === season)?.name})
      </p>
      <div className="relative overflow-hidden rounded-lg border border-black/10 bg-white/60">
        {bannerText.trim() && (
          <div
            className="px-2 py-1 text-center text-[11px] font-medium text-white"
            style={{ backgroundColor: bannerBg }}
          >
            {seasonIcon ? `${seasonIcon} ` : ""}
            {bannerText.trim()}
          </div>
        )}
        <div className="relative flex min-h-[84px] items-center justify-center px-10 py-4">
          {season === "paws" && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-between px-4 text-base opacity-40">
              <span>🐾</span>
              <span>🦴</span>
              <span>🐾</span>
            </div>
          )}
          {season === "noel" && (
            <div className="pointer-events-none absolute inset-0 flex items-start justify-between px-3 pt-2 text-base">
              <span>🎄❄️</span>
              <span className="text-sky-600">❄️</span>
              <span>🔔🎄</span>
            </div>
          )}
          {season === "tet" && (
            <div className="pointer-events-none absolute inset-0 flex items-start justify-between px-3 pt-2 text-base">
              <span>🌼🏮</span>
              <span className="text-pink-500">🌸</span>
              <span>🏮🌸</span>
            </div>
          )}
          {season === "mid_autumn" && (
            <div className="pointer-events-none absolute inset-0 flex items-start justify-between px-3 pt-2 text-base">
              <span>🏮✨</span>
              <span className="text-amber-500">✨</span>
              <span>🌕✨</span>
            </div>
          )}
          <div className="relative z-10 w-full max-w-[230px] rounded-md border border-black/10 bg-white px-3 py-2 text-center shadow-xs">
            <span
              className="inline-block rounded-full px-3 py-0.5 text-[11px] font-semibold text-white"
              style={{ backgroundColor: primaryColor }}
            >
              Khung nội dung sản phẩm ở giữa
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
