"use client";

import type { CSSProperties } from "react";
import { useEffect, useState } from "react";
import type { SiteThemeDto } from "@/lib/api-client";
import { DEFAULT_SEASONAL_KEY, isValidSeasonalKey, type SeasonalKey } from "@/lib/themes";

type Particle = {
  left: string;
  size: number;
  duration: string;
  delay: string;
  drift: string;
  spin: string;
  opacity: number;
  variant: 0 | 1 | 2;
};

const PARTICLES: Particle[] = [
  { left: "3%", size: 14, duration: "13s", delay: "-2s", drift: "24px", spin: "220deg", opacity: 0.72, variant: 0 },
  { left: "7%", size: 10, duration: "16s", delay: "-9s", drift: "-18px", spin: "180deg", opacity: 0.55, variant: 1 },
  { left: "11%", size: 16, duration: "11s", delay: "-5s", drift: "30px", spin: "260deg", opacity: 0.68, variant: 2 },
  { left: "16%", size: 11, duration: "15s", delay: "-12s", drift: "-22px", spin: "200deg", opacity: 0.5, variant: 0 },
  { left: "24%", size: 13, duration: "14s", delay: "-4s", drift: "16px", spin: "240deg", opacity: 0.45, variant: 1 },
  { left: "37%", size: 10, duration: "17s", delay: "-8s", drift: "-14px", spin: "180deg", opacity: 0.35, variant: 2 },
  { left: "52%", size: 12, duration: "15s", delay: "-1s", drift: "20px", spin: "220deg", opacity: 0.35, variant: 0 },
  { left: "68%", size: 11, duration: "16s", delay: "-10s", drift: "-24px", spin: "200deg", opacity: 0.4, variant: 1 },
  { left: "79%", size: 14, duration: "13s", delay: "-6s", drift: "22px", spin: "250deg", opacity: 0.5, variant: 2 },
  { left: "86%", size: 16, duration: "12s", delay: "-3s", drift: "-26px", spin: "240deg", opacity: 0.68, variant: 0 },
  { left: "91%", size: 11, duration: "15s", delay: "-11s", drift: "18px", spin: "190deg", opacity: 0.58, variant: 1 },
  { left: "95%", size: 15, duration: "14s", delay: "-7s", drift: "-20px", spin: "260deg", opacity: 0.72, variant: 2 },
  { left: "5%", size: 9, duration: "18s", delay: "-14s", drift: "15px", spin: "160deg", opacity: 0.55, variant: 1 },
  { left: "93%", size: 9, duration: "19s", delay: "-15s", drift: "-16px", spin: "170deg", opacity: 0.55, variant: 0 },
];

const STARS = [
  { left: "5%", top: "28%", size: 14, delay: "0s" },
  { left: "9%", top: "50%", size: 10, delay: "1.1s" },
  { left: "4%", top: "72%", size: 12, delay: "0.6s" },
  { left: "92%", top: "32%", size: 14, delay: "0.8s" },
  { left: "95%", top: "56%", size: 11, delay: "1.7s" },
  { left: "90%", top: "76%", size: 13, delay: "0.3s" },
];

function particleStyle(p: Particle): CSSProperties {
  return {
    left: p.left,
    width: `${p.size}px`,
    height: `${p.size}px`,
    "--flake-duration": p.duration,
    "--flake-delay": p.delay,
    "--flake-drift": p.drift,
    "--flake-spin": p.spin,
    "--flake-opacity": p.opacity,
  } as CSSProperties;
}

export function SeasonalDecor({
  initialSeasonalTheme = DEFAULT_SEASONAL_KEY,
}: {
  initialSeasonalTheme?: string;
}) {
  const [seasonal, setSeasonal] = useState<SeasonalKey>(
    isValidSeasonalKey(initialSeasonalTheme) ? initialSeasonalTheme : DEFAULT_SEASONAL_KEY,
  );

  useEffect(() => {
    const onTheme = (event: Event) => {
      const detail = (event as CustomEvent<SiteThemeDto>).detail;
      if (!detail) return;
      setSeasonal(
        isValidSeasonalKey(detail.seasonal_theme) ? detail.seasonal_theme : DEFAULT_SEASONAL_KEY,
      );
    };
    window.addEventListener("pethome:theme", onTheme);
    return () => window.removeEventListener("pethome:theme", onTheme);
  }, []);

  if (seasonal === "none") return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 select-none overflow-hidden"
    >
      {seasonal === "paws" && <PawsBackdrop />}
      {seasonal === "noel" && <NoelBackdrop />}
      {seasonal === "tet" && <TetBackdrop />}
      {seasonal === "mid_autumn" && <MidAutumnBackdrop />}
    </div>
  );
}

function PawsBackdrop() {
  return (
    <>
      {/* Subtle repeating paw & bone pattern visible especially in outer desktop margins */}
      <svg className="h-full w-full text-forest opacity-[0.065]">
        <defs>
          <pattern id="pethome-paws-pattern" width="140" height="140" patternUnits="userSpaceOnUse">
            <g transform="translate(22 20) rotate(-18)" fill="currentColor">
              <ellipse cx="14" cy="18" rx="8" ry="6.5" />
              <circle cx="6" cy="8" r="3" />
              <circle cx="12.5" cy="5.5" r="3" />
              <circle cx="19.5" cy="7" r="3" />
              <circle cx="23.5" cy="13" r="2.7" />
            </g>
            <g transform="translate(86 82) rotate(22)" fill="currentColor">
              <rect x="6" y="7" width="16" height="5" rx="2.5" />
              <circle cx="6" cy="7" r="3.2" />
              <circle cx="6" cy="12" r="3.2" />
              <circle cx="22" cy="7" r="3.2" />
              <circle cx="22" cy="12" r="3.2" />
            </g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#pethome-paws-pattern)" />
      </svg>

      <div className="hidden xl:block">
        <div className="animate-seasonal-float absolute bottom-10 left-6 text-forest/15">
          <PawCluster />
        </div>
        <div className="animate-seasonal-float absolute bottom-14 right-6 scale-x-[-1] text-forest/15">
          <PawCluster />
        </div>
      </div>
    </>
  );
}

function PawCluster() {
  return (
    <svg width="96" height="96" viewBox="0 0 96 96" fill="currentColor">
      <g transform="translate(10 46) rotate(-14)">
        <ellipse cx="18" cy="24" rx="10" ry="8" />
        <circle cx="8" cy="12" r="4" />
        <circle cx="16" cy="8" r="4" />
        <circle cx="25" cy="10" r="4" />
        <circle cx="30" cy="18" r="3.5" />
      </g>
      <g transform="translate(46 12) rotate(12) scale(0.8)">
        <ellipse cx="18" cy="24" rx="10" ry="8" />
        <circle cx="8" cy="12" r="4" />
        <circle cx="16" cy="8" r="4" />
        <circle cx="25" cy="10" r="4" />
        <circle cx="30" cy="18" r="3.5" />
      </g>
    </svg>
  );
}

function NoelBackdrop() {
  return (
    <>
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 8% 15%, rgba(180, 35, 24, 0.06), transparent 32%), radial-gradient(circle at 92% 15%, rgba(22, 101, 52, 0.08), transparent 32%)",
        }}
      />

      {/* Side-margin pine branches & swaying ornaments on desktop */}
      <div className="hidden xl:block">
        <div
          className="absolute left-0 w-32 2xl:w-44"
          style={{ top: "var(--site-header-height, 9.5rem)" }}
        >
          <NoelCorner side="left" />
        </div>
        <div
          className="absolute right-0 w-32 2xl:w-44"
          style={{ top: "var(--site-header-height, 9.5rem)" }}
        >
          <NoelCorner side="right" />
        </div>
      </div>

      {/* Gentle falling snowflakes */}
      {PARTICLES.map((p, idx) => (
        <span
          key={`snow-${idx}`}
          style={particleStyle(p)}
          className="animate-seasonal-fall absolute -top-6 block text-sky-600/75"
        >
          {p.variant === 1 ? (
            <span className="block h-full w-full rounded-full bg-white shadow-[0_0_6px_rgba(14,107,168,0.35)]" />
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-full w-full drop-shadow-sm">
              <path d="M12 2v20M4.93 7l14.14 10M19.07 7L4.93 17" strokeLinecap="round" />
              <path d="M10 4l2 2 2-2M10 20l2-2 2 2" strokeLinecap="round" />
            </svg>
          )}
        </span>
      ))}
    </>
  );
}

function NoelCorner({ side }: { side: "left" | "right" }) {
  return (
    <svg
      viewBox="0 0 180 190"
      fill="none"
      className={`h-auto w-full ${side === "right" ? "-scale-x-100" : ""}`}
    >
      {/* Pine needles */}
      <path d="M-8 10 C45 14, 95 26, 138 56" stroke="#165336" strokeWidth="14" strokeLinecap="round" opacity="0.88" />
      <path d="M-6 28 C40 34, 82 52, 112 82" stroke="#1f6b47" strokeWidth="11" strokeLinecap="round" opacity="0.82" />
      <path d="M-10 46 C26 56, 55 72, 76 102" stroke="#14452d" strokeWidth="10" strokeLinecap="round" opacity="0.8" />
      {/* Holly berries */}
      <circle cx="42" cy="24" r="5.5" fill="#c81e1e" />
      <circle cx="52" cy="30" r="4.5" fill="#dc2626" />
      <circle cx="96" cy="48" r="5" fill="#c81e1e" />
      {/* Hanging ornament */}
      <g className="animate-seasonal-sway" style={{ transformOrigin: "82px 44px" }}>
        <line x1="82" y1="44" x2="82" y2="82" stroke="#b45309" strokeWidth="2" />
        <rect x="77" y="80" width="10" height="5" rx="1.5" fill="#d97706" />
        <circle cx="82" cy="100" r="16" fill="#c81e1e" />
        <path d="M76 92 C78 88, 84 88, 88 92" stroke="#fca5a5" strokeWidth="2" strokeLinecap="round" />
      </g>
      {/* Second smaller gold ornament */}
      <g className="animate-seasonal-sway" style={{ transformOrigin: "126px 56px", animationDelay: "-1.5s" }}>
        <line x1="126" y1="56" x2="126" y2="96" stroke="#b45309" strokeWidth="1.8" />
        <circle cx="126" cy="108" r="11" fill="#eab308" />
        <circle cx="122" cy="104" r="2.5" fill="#fef9c3" />
      </g>
    </svg>
  );
}

function TetBackdrop() {
  return (
    <>
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 8% 16%, rgba(220, 38, 38, 0.06), transparent 34%), radial-gradient(circle at 92% 16%, rgba(234, 179, 8, 0.08), transparent 34%)",
        }}
      />

      <div className="hidden xl:block">
        <div
          className="absolute left-0 w-36 2xl:w-48"
          style={{ top: "var(--site-header-height, 9.5rem)" }}
        >
          <TetCorner side="left" blossom="mai" />
        </div>
        <div
          className="absolute right-0 w-36 2xl:w-48"
          style={{ top: "var(--site-header-height, 9.5rem)" }}
        >
          <TetCorner side="right" blossom="dao" />
        </div>
      </div>

      {/* Falling mai & dao petals */}
      {PARTICLES.map((p, idx) => {
        const isMai = idx % 2 === 0;
        return (
          <span
            key={`petal-${idx}`}
            style={particleStyle(p)}
            className={`animate-seasonal-fall absolute -top-6 block ${
              isMai ? "text-amber-400" : "text-pink-400"
            }`}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-full w-full">
              <circle cx="12" cy="6" r="4.2" />
              <circle cx="17.7" cy="10.2" r="4.2" />
              <circle cx="15.5" cy="16.8" r="4.2" />
              <circle cx="8.5" cy="16.8" r="4.2" />
              <circle cx="6.3" cy="10.2" r="4.2" />
              <circle cx="12" cy="12" r="2.6" fill={isMai ? "#b45309" : "#be185d"} />
            </svg>
          </span>
        );
      })}
    </>
  );
}

function TetCorner({ side, blossom }: { side: "left" | "right"; blossom: "mai" | "dao" }) {
  const petal = blossom === "mai" ? "#facc15" : "#f472b6";
  const center = blossom === "mai" ? "#b45309" : "#be185d";
  return (
    <svg
      viewBox="0 0 190 210"
      fill="none"
      className={`h-auto w-full ${side === "right" ? "-scale-x-100" : ""}`}
    >
      {/* Blossom branch */}
      <path d="M-8 22 C44 26, 94 42, 146 34" stroke="#6b4423" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M44 30 C72 52, 92 68, 122 86" stroke="#6b4423" strokeWidth="4" strokeLinecap="round" />
      {/* Blossoms */}
      {[
        { x: 34, y: 24, s: 1 },
        { x: 76, y: 34, s: 0.85 },
        { x: 136, y: 34, s: 0.95 },
        { x: 108, y: 76, s: 0.8 },
      ].map((f, i) => (
        <g key={i} transform={`translate(${f.x} ${f.y}) scale(${f.s})`}>
          <circle cx="0" cy="-6" r="4.5" fill={petal} />
          <circle cx="5.7" cy="-1.8" r="4.5" fill={petal} />
          <circle cx="3.5" cy="4.8" r="4.5" fill={petal} />
          <circle cx="-3.5" cy="4.8" r="4.5" fill={petal} />
          <circle cx="-5.7" cy="-1.8" r="4.5" fill={petal} />
          <circle cx="0" cy="0" r="2.4" fill={center} />
        </g>
      ))}
      {/* Hanging red & gold lantern */}
      <g className="animate-seasonal-sway" style={{ transformOrigin: "64px 32px" }}>
        <line x1="64" y1="32" x2="64" y2="74" stroke="#b45309" strokeWidth="2" />
        <rect x="52" y="72" width="24" height="5" rx="2" fill="#eab308" />
        <ellipse cx="64" cy="96" rx="20" ry="22" fill="#dc2626" />
        <ellipse cx="64" cy="96" rx="10" ry="22" fill="none" stroke="#facc15" strokeWidth="1.4" opacity="0.8" />
        <rect x="54" y="116" width="20" height="5" rx="2" fill="#eab308" />
        <line x1="60" y1="121" x2="58" y2="142" stroke="#eab308" strokeWidth="2" />
        <line x1="64" y1="121" x2="64" y2="146" stroke="#dc2626" strokeWidth="2.4" />
        <line x1="68" y1="121" x2="70" y2="142" stroke="#eab308" strokeWidth="2" />
      </g>
    </svg>
  );
}

function MidAutumnBackdrop() {
  return (
    <>
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 90% 18%, rgba(245, 158, 11, 0.12), transparent 34%), radial-gradient(circle at 10% 18%, rgba(30, 58, 138, 0.06), transparent 32%)",
        }}
      />

      <div className="hidden xl:block">
        {/* Top-left hanging lantern */}
        <div
          className="absolute left-2 w-28 2xl:w-36"
          style={{ top: "var(--site-header-height, 9.5rem)" }}
        >
          <svg viewBox="0 0 140 170" fill="none" className="h-auto w-full">
            <g className="animate-seasonal-sway" style={{ transformOrigin: "54px 0px" }}>
              <line x1="54" y1="0" x2="54" y2="48" stroke="#b45309" strokeWidth="2" />
              <polygon
                points="54,48 64,68 86,70 69,84 74,106 54,94 34,106 39,84 22,70 44,68"
                fill="#f59e0b"
                stroke="#b45309"
                strokeWidth="2"
              />
              <circle cx="54" cy="78" r="8" fill="#fef3c7" opacity="0.85" />
              <line x1="54" y1="95" x2="54" y2="128" stroke="#dc2626" strokeWidth="2.5" />
            </g>
          </svg>
        </div>

        {/* Top-right full moon & cloud */}
        <div
          className="absolute right-4 w-32 2xl:w-44"
          style={{ top: "var(--site-header-height, 9.5rem)" }}
        >
          <svg viewBox="0 0 180 180" fill="none" className="h-auto w-full">
            <circle cx="110" cy="68" r="42" fill="#fde68a" opacity="0.88" />
            <circle cx="110" cy="68" r="52" fill="#fbbf24" opacity="0.18" />
            <path
              d="M36 106 C36 96, 48 92, 56 96 C62 84, 82 86, 86 98 C96 96, 106 102, 104 112 L42 112 C38 112, 36 110, 36 106 Z"
              fill="#fef3c7"
              opacity="0.85"
            />
          </svg>
        </div>
      </div>

      {/* Twinkling stars */}
      {STARS.map((s, idx) => (
        <span
          key={`star-${idx}`}
          style={{
            left: s.left,
            top: s.top,
            width: `${s.size}px`,
            height: `${s.size}px`,
            animationDelay: s.delay,
          }}
          className="animate-seasonal-twinkle absolute hidden text-amber-500/70 xl:block"
        >
          <svg viewBox="0 0 24 24" fill="currentColor" className="h-full w-full">
            <path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 16.8l-6.2 4.5 2.4-7.4L2 9.4h7.6L12 2z" />
          </svg>
        </span>
      ))}
    </>
  );
}
