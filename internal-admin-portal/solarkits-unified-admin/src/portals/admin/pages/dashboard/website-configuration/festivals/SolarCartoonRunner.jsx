import React from "react";

const FESTIVAL_THEME_CONFIG = {
  new_year: {
    headline: "HAPPY NEW YEAR 2027!",
    subtext: "New Offers Are Waiting — Login & Unlock!",
    bg: "linear-gradient(90deg, #4c0a17 0%, #8f1422 25%, #0f172a 50%, #8f1422 75%, #4c0a17 100%)",
    bulbs: ["#fde047", "#f43f5e", "#22c55e", "#7dd3fc"],
    bursts: [
      ["#fde047", "#fb7185"],
      ["#7dd3fc", "#fde047"],
      ["#34d399", "#fb923c"],
    ],
    pillBg: "linear-gradient(90deg, #b91c1c, #dc2626, #b45309)",
    titleColor: "#fde047",
    showTrees: true,
    showSnow: true,
    showDiyas: false,
    showGulal: false,
  },
  christmas: {
    headline: "MERRY CHRISTMAS!",
    subtext: "Festive Solar Deals Are Live — Shop Now!",
    bg: "linear-gradient(90deg, #4c0a17 0%, #991b1b 30%, #14532d 50%, #991b1b 70%, #4c0a17 100%)",
    bulbs: ["#fde047", "#ef4444", "#22c55e", "#e0f2fe"],
    bursts: [
      ["#ef4444", "#fde047"],
      ["#22c55e", "#fffbeb"],
      ["#fde047", "#7dd3fc"],
    ],
    pillBg: "linear-gradient(90deg, #991b1b, #15803d, #991b1b)",
    titleColor: "#fffbeb",
    showTrees: true,
    showSnow: true,
    showDiyas: false,
    showGulal: false,
  },
  diwali: {
    headline: "HAPPY DIWALI!",
    subtext: "Festival of Lights Offers — Login & Win!",
    bg: "linear-gradient(90deg, #431407 0%, #9a3412 28%, #7f1d1d 50%, #b45309 74%, #431407 100%)",
    bulbs: ["#fde047", "#fb923c", "#f59e0b", "#fef08a"],
    bursts: [
      ["#fde047", "#fb923c"],
      ["#fef08a", "#f43f5e"],
      ["#f59e0b", "#fcd34d"],
    ],
    pillBg: "linear-gradient(90deg, #b45309, #ea580c, #991b1b)",
    titleColor: "#fde047",
    showTrees: false,
    showSnow: false,
    showDiyas: true,
    showGulal: false,
  },
  holi: {
    headline: "HAPPY HOLI!",
    subtext: "Rangon Bhari Solar Offers — Login & Unlock!",
    bg: "linear-gradient(90deg, #4c1d95 0%, #be185d 28%, #0e7490 52%, #ca8a04 76%, #4c1d95 100%)",
    bulbs: ["#f472b6", "#fde047", "#22d3ee", "#4ade80", "#fb923c"],
    bursts: [
      ["#f472b6", "#fde047"],
      ["#22d3ee", "#4ade80"],
      ["#fb923c", "#c084fc"],
    ],
    pillBg: "linear-gradient(90deg, #db2777, #7c3aed, #0891b2)",
    titleColor: "#fef08a",
    showTrees: false,
    showSnow: false,
    showDiyas: false,
    showGulal: true,
  },
  tricolor: {
    headline: "HAPPY REPUBLIC DAY!",
    subtext: "Proud Solar India — Special Festive Deals!",
    bg: "linear-gradient(90deg, #9a3412 0%, #ea580c 26%, #1e3a8a 50%, #15803d 76%, #14532d 100%)",
    bulbs: ["#ff9933", "#ffffff", "#138808", "#60a5fa"],
    bursts: [
      ["#ff9933", "#fde047"],
      ["#ffffff", "#60a5fa"],
      ["#22c55e", "#fffbeb"],
    ],
    pillBg: "linear-gradient(90deg, #ea580c, #1e3a8a, #15803d)",
    titleColor: "#ffffff",
    showTrees: false,
    showSnow: false,
    showDiyas: false,
    showGulal: false,
  },
  sale: {
    headline: "MEGA SOLAR SALE!",
    subtext: "Limited-Time Deals — Login & Claim Offers!",
    bg: "linear-gradient(90deg, #0f172a 0%, #1e3a8a 30%, #b45309 50%, #1e3a8a 70%, #0f172a 100%)",
    bulbs: ["#fde047", "#38bdf8", "#fbbf24", "#ffffff"],
    bursts: [
      ["#fde047", "#38bdf8"],
      ["#fb923c", "#fef08a"],
      ["#34d399", "#fde047"],
    ],
    pillBg: "linear-gradient(90deg, #1d4ed8, #b45309)",
    titleColor: "#fde047",
    showTrees: false,
    showSnow: false,
    showDiyas: false,
    showGulal: false,
  },
  custom: {
    headline: "SPECIAL FESTIVAL OFFERS!",
    subtext: "Explore Exciting Deals — Login & Unlock!",
    bg: "linear-gradient(90deg, #0f172a 0%, #253880 35%, #b45309 70%, #0f172a 100%)",
    bulbs: ["#fde047", "#f43f5e", "#38bdf8", "#34d399"],
    bursts: [
      ["#fde047", "#fb7185"],
      ["#38bdf8", "#fde047"],
      ["#34d399", "#fb923c"],
    ],
    pillBg: "linear-gradient(90deg, #253880, #b45309)",
    titleColor: "#fde047",
    showTrees: false,
    showSnow: false,
    showDiyas: false,
    showGulal: false,
  },
};

const getThemeCfg = (theme) => FESTIVAL_THEME_CONFIG[theme] || FESTIVAL_THEME_CONFIG.new_year;

function TechWithPanel({ scale = 1 }) {
  return (
    <svg width={44 * scale} height={38 * scale} viewBox="0 0 44 38" fill="none" aria-hidden="true" className="sk-cartoon-bob">
      <g transform="rotate(-10 22 10)">
        <rect x="6" y="4" width="32" height="10" rx="2" fill="#0f172a" stroke="#fbbf24" strokeWidth="1.2" />
        <rect x="8" y="6" width="8" height="6" fill="#2563eb" />
        <rect x="18" y="6" width="8" height="6" fill="#1d4ed8" />
        <rect x="28" y="6" width="8" height="6" fill="#2563eb" />
      </g>
      <path d="M16 17a6 6 0 0 1 12 0H16Z" fill="#facc15" stroke="#a16207" strokeWidth="0.8" />
      <rect x="14.5" y="16.5" width="15" height="2" rx="1" fill="#eab308" />
      <circle cx="22" cy="21" r="3.6" fill="#fed7aa" />
      <circle cx="23.2" cy="20.6" r="0.6" fill="#1e293b" />
      <rect x="18.2" y="24.5" width="7.6" height="7" rx="2" fill="#f97316" />
      <rect x="18.2" y="27.2" width="7.6" height="1.2" fill="#fef08a" />
      <rect x="14.5" y="14" width="2.2" height="11" rx="1" fill="#38bdf8" className="sk-cartoon-arm" />
      <rect x="27.3" y="14" width="2.2" height="11" rx="1" fill="#38bdf8" className="sk-cartoon-arm" />
      <rect x="19" y="31" width="2.5" height="6" rx="1" fill="#1e3a8a" className="sk-cartoon-leg-a" />
      <rect x="22.8" y="31" width="2.5" height="6" rx="1" fill="#1e3a8a" className="sk-cartoon-leg-b" />
    </svg>
  );
}

function RooftopInstallerCrew({ scale = 1 }) {
  return (
    <span className="inline-flex items-end gap-2">
      <svg width={48 * scale} height={38 * scale} viewBox="0 0 48 38" fill="none" aria-hidden="true" className="sk-cartoon-bob">
        <circle cx="40" cy="8" r="4.5" fill="#fbbf24" />
        <path d="M4 36L20 20L38 36H4Z" fill="#334155" />
        <g transform="rotate(-38 20 20)">
          <rect x="8" y="12" width="18" height="8" rx="1.2" fill="#1d4ed8" stroke="#e2e8f0" strokeWidth="1" />
          <line x1="14" y1="12" x2="14" y2="20" stroke="#93c5fd" strokeWidth="0.7" />
          <line x1="20" y1="12" x2="20" y2="20" stroke="#93c5fd" strokeWidth="0.7" />
        </g>
        <path d="M27 17a4.5 4.5 0 0 1 9 0h-9Z" fill="#facc15" />
        <circle cx="31.5" cy="20" r="3" fill="#fed7aa" />
        <rect x="28.5" y="23" width="6" height="7" rx="1.6" fill="#0ea5e9" />
        <rect x="25" y="22.5" width="4" height="2" rx="1" fill="#fbbf24" className="sk-cartoon-arm" />
        <rect x="29" y="30" width="2" height="6" rx="1" fill="#0f172a" className="sk-cartoon-leg-a" />
        <rect x="32" y="30" width="2" height="6" rx="1" fill="#0f172a" className="sk-cartoon-leg-b" />
      </svg>
      <TechWithPanel scale={scale * 0.9} />
    </span>
  );
}

function SolarDeliveryVan({ scale = 1 }) {
  return (
    <svg width={64 * scale} height={36 * scale} viewBox="0 0 64 36" fill="none" aria-hidden="true" className="sk-cartoon-bob">
      <rect x="8" y="5" width="28" height="6" rx="1.5" fill="#1d4ed8" stroke="#fbbf24" strokeWidth="1" />
      <line x1="17" y1="5" x2="17" y2="11" stroke="#bfdbfe" strokeWidth="0.8" />
      <line x1="27" y1="5" x2="27" y2="11" stroke="#bfdbfe" strokeWidth="0.8" />
      <path d="M4 13h36v16H4V13Z" fill="#ffffff" stroke="#1e3a8a" strokeWidth="1.4" />
      <path d="M40 16h12l7 6v7H40V16Z" fill="#f59e0b" stroke="#1e3a8a" strokeWidth="1.4" />
      <path d="M44 18h6.5l4.5 4.2H44V18Z" fill="#bae6fd" />
      <rect x="6" y="20" width="32" height="4" rx="1" fill="#1e3a8a" />
      <circle cx="15" cy="29.5" r="4.5" fill="#0f172a" />
      <circle cx="15" cy="29.5" r="2" fill="#e2e8f0" />
      <circle cx="49" cy="29.5" r="4.5" fill="#0f172a" />
      <circle cx="49" cy="29.5" r="2" fill="#e2e8f0" />
      <rect x="57" y="24" width="3" height="2.5" rx="1" fill="#fef08a" />
    </svg>
  );
}

function RocketFireworkBurst({ scale = 1 }) {
  return (
    <svg width={62 * scale} height={62 * scale} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <g className="sk-firework-burst-ring">
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg, idx) => (
          <line
            key={deg}
            x1="32"
            y1="32"
            x2={32 + Math.cos((deg * Math.PI) / 180) * 24}
            y2={32 + Math.sin((deg * Math.PI) / 180) * 24}
            stroke={idx % 2 === 0 ? "#fde047" : "#fb7185"}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        ))}
        <circle cx="32" cy="32" r="6" fill="#fef08a" />
      </g>
      <g transform="rotate(42 32 32)">
        <path d="M27 42 L32 58 L37 42 Z" fill="#f97316" className="sk-rocket-flame-flicker" />
        <path d="M29.5 42 L32 52 L34.5 42 Z" fill="#fef08a" className="sk-rocket-flame-flicker" />
        <rect x="26" y="18" width="12" height="24" rx="4" fill="#dc2626" stroke="#fde047" strokeWidth="1.5" />
        <rect x="26" y="27" width="12" height="5" fill="#fde047" />
        <path d="M24 20 L32 7 L40 20 Z" fill="#fbbf24" />
        <path d="M26 34 L19 42 L26 42 Z" fill="#ef4444" />
        <path d="M38 34 L45 42 L38 42 Z" fill="#ef4444" />
      </g>
    </svg>
  );
}

function MiniXmasTree({ scale = 1 }) {
  return (
    <svg width={30 * scale} height={42 * scale} viewBox="0 0 32 46" fill="none" aria-hidden="true">
      <rect x="13.5" y="38" width="5" height="7" rx="1" fill="#7c3f1d" />
      <path d="M16 14 L3 38 H29 Z" fill="#14532d" />
      <path d="M16 10 L6 28 H26 Z" fill="#15803d" />
      <path d="M16 6 L9 19 H23 Z" fill="#22c55e" />
      <circle cx="11" cy="31" r="2" fill="#ef4444" className="sk-fw-bulb-a" />
      <circle cx="21" cy="32" r="2" fill="#fde047" className="sk-fw-bulb-b" />
      <circle cx="14" cy="22" r="1.8" fill="#fde047" className="sk-fw-bulb-a" />
      <circle cx="19" cy="21" r="1.8" fill="#7dd3fc" className="sk-fw-bulb-b" />
      <path d="M16 0.5 L17.6 4.2 L21.5 4.6 L18.5 7.1 L19.4 10.9 L16 8.9 L12.6 10.9 L13.5 7.1 L10.5 4.6 L14.4 4.2 Z" fill="#fde047" className="sk-fw-bulb-a" />
    </svg>
  );
}

function MiniDiya({ scale = 1 }) {
  return (
    <svg width={34 * scale} height={30 * scale} viewBox="0 0 34 30" fill="none" aria-hidden="true">
      <ellipse cx="17" cy="11" rx="8" ry="8" fill="#f59e0b" opacity="0.28" className="sk-fw-diya-flame" />
      <path d="M17 3 C12.5 9.5 12.5 14 17 16 C21.5 14 21.5 9.5 17 3 Z" fill="#fb923c" className="sk-fw-diya-flame" />
      <path d="M17 7 C14.5 10.5 14.5 13.5 17 15 C19.5 13.5 19.5 10.5 17 7 Z" fill="#fef08a" className="sk-fw-diya-flame" />
      <path d="M5 17 C7 25 27 25 29 17 Z" fill="#c2410c" stroke="#fbbf24" strokeWidth="1.2" />
      <ellipse cx="17" cy="17" rx="12" ry="2.6" fill="#9a3412" stroke="#fde047" strokeWidth="1" />
    </svg>
  );
}

function RoofFittingStation({ delayClass = "" }) {
  return (
    <div className="inline-flex items-end gap-1 shrink-0" aria-hidden="true">
      <svg width="78" height="44" viewBox="0 0 84 48" fill="none">
        <path d="M4 44 L42 12 L80 44 Z" fill="#1e293b" stroke="#fbbf24" strokeWidth="1" strokeOpacity="0.4" />
        <line x1="12" y1="44" x2="72" y2="44" stroke="#e2e8f0" strokeWidth="2" />
        <g className={`sk-fw-panel-1 ${delayClass}`}>
          <rect x="17" y="24" width="16" height="14" rx="1.5" fill="#1d4ed8" stroke="#fde047" strokeWidth="1.2" />
          <line x1="25" y1="24" x2="25" y2="38" stroke="#bae6fd" strokeWidth="0.7" />
        </g>
        <g className={`sk-fw-panel-2 ${delayClass}`}>
          <rect x="35" y="19" width="16" height="14" rx="1.5" fill="#2563eb" stroke="#fde047" strokeWidth="1.2" />
          <line x1="43" y1="19" x2="43" y2="33" stroke="#bae6fd" strokeWidth="0.7" />
        </g>
        <g className={`sk-fw-panel-3 ${delayClass}`}>
          <rect x="53" y="24" width="16" height="14" rx="1.5" fill="#1d4ed8" stroke="#fde047" strokeWidth="1.2" />
          <line x1="61" y1="24" x2="61" y2="38" stroke="#bae6fd" strokeWidth="0.7" />
        </g>
        <circle cx="43" cy="10" r="6" fill="#10b981" className={`sk-fw-done-check ${delayClass}`} />
        <path d="M40 10 L42.2 12.2 L46.2 7.8" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" fill="none" className={`sk-fw-done-check ${delayClass}`} />
      </svg>
    </div>
  );
}

const FW_SNOW = Array.from({ length: 16 }, (_, i) => ({
  left: `${(i * 6.4 + 2) % 98}%`,
  delay: `${(i * 0.37) % 4}s`,
  size: i % 3 === 0 ? 5 : 3.5,
}));

const GULAL_DOTS = ["#f472b6", "#fde047", "#22d3ee", "#4ade80", "#fb923c", "#c084fc"];

/* ── FULL-WIDTH SCENE 1: Theme-Aware Solar Crew Fitting Parade (Xmas / New Year / Diwali / Holi / Tricolor / Sale) ── */
function FullWidthSolarXmasCrew({
  variant = "hero_bottom",
  festivalTheme = "new_year",
  speedSec = 18,
  headlineText = "",
  bannerText = "",
  ctaUrl = "",
}) {
  const cfg = getThemeCfg(festivalTheme);
  const isStrip = variant === "strip";
  const barHeight = isStrip ? "48px" : variant === "preview" ? "84px" : "86px";
  const effSpeed = `${Math.min(36, Math.max(8, Number(speedSec) || 18))}s`;
  const chipMsg = bannerText || headlineText || "";

  return (
    <div
      className={`sk-fw-xmas-stage ${isStrip ? "sk-fw-xmas-stage--strip" : ""}`}
      style={{
        height: barHeight,
        "--sk-anim-speed": effSpeed,
        background: isStrip ? "transparent" : cfg.bg,
      }}
      aria-hidden={!ctaUrl}
    >
      {/* Full-width twinkling lights / festival bulbs */}
      <div className="sk-fw-lights" aria-hidden="true">
        {Array.from({ length: isStrip ? 18 : 26 }).map((_, idx) => (
          <span
            key={idx}
            className={`sk-fw-bulb ${idx % 2 === 0 ? "sk-fw-bulb-a" : "sk-fw-bulb-b"}`}
            style={{ background: cfg.bulbs[idx % cfg.bulbs.length], animationDelay: `${(idx % 5) * 0.35}s` }}
          />
        ))}
      </div>

      {/* Snowflakes (Xmas / New Year) OR Gulal dots (Holi) OR Golden sparks (Diwali) */}
      {(cfg.showSnow || cfg.showGulal || cfg.showDiyas) && (
        <div className="sk-fest-particles" aria-hidden="true">
          {FW_SNOW.map((s, i) => (
            <span
              key={i}
              className="sk-fw-snowflake"
              style={{
                left: s.left,
                width: cfg.showGulal ? s.size + 3 : s.size,
                height: cfg.showGulal ? s.size + 3 : s.size,
                background: cfg.showGulal ? GULAL_DOTS[i % GULAL_DOTS.length] : cfg.showDiyas ? "#fde68a" : "rgba(255,255,255,0.92)",
                animationDelay: s.delay,
              }}
            />
          ))}
        </div>
      )}

      {!isStrip && cfg.showSnow && <div className="sk-fw-snowfloor" aria-hidden="true" />}

      {!isStrip && (
        <>
          <div className="sk-fw-end-left" aria-hidden="true">
            {cfg.showTrees && <MiniXmasTree scale={variant === "preview" ? 0.95 : 1.15} />}
            {cfg.showDiyas && <MiniDiya scale={variant === "preview" ? 0.95 : 1.1} />}
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full bg-white/95 border border-amber-300 text-[#1e3a8a] font-black text-[10px] tracking-wide shadow-sm">
              SOLARKITS
            </span>
          </div>
          <div className="sk-fw-end-right" aria-hidden="true">
            {cfg.showTrees && <MiniXmasTree scale={variant === "preview" ? 0.95 : 1.15} />}
            {cfg.showDiyas && <MiniDiya scale={variant === "preview" ? 0.95 : 1.1} />}
          </div>

          <div className="sk-fw-stations" aria-hidden="true">
            <RoofFittingStation delayClass="sk-fw-delay-1" />
            <span className="hidden md:inline-flex">
              {cfg.showTrees ? <MiniXmasTree scale={0.78} /> : cfg.showDiyas ? <MiniDiya scale={0.95} /> : null}
            </span>
            <RoofFittingStation delayClass="sk-fw-delay-2" />
            <span className="hidden md:inline-flex">
              {cfg.showTrees ? <MiniXmasTree scale={0.78} /> : cfg.showDiyas ? <MiniDiya scale={0.95} /> : null}
            </span>
            <span className="hidden lg:inline-flex"><RoofFittingStation delayClass="sk-fw-delay-3" /></span>
          </div>
        </>
      )}

      <div className="sk-fw-march sk-fw-march-1" aria-hidden="true">
        <TechWithPanel scale={isStrip ? 0.68 : 1.05} />
      </div>
      <div className="sk-fw-march sk-fw-march-2" aria-hidden="true">
        <RooftopInstallerCrew scale={isStrip ? 0.62 : 0.95} />
      </div>
      {!isStrip && (
        <div className="sk-fw-march sk-fw-march-3" aria-hidden="true">
          <SolarDeliveryVan scale={0.95} />
        </div>
      )}

      {chipMsg && !isStrip && (
        <div className="sk-fw-center-pill">
          {ctaUrl ? (
            <a href={ctaUrl} style={{ pointerEvents: "auto", background: cfg.pillBg }} className="sk-fw-cta-chip">
              {chipMsg}
            </a>
          ) : (
            <span style={{ background: cfg.pillBg }} className="sk-fw-cta-chip">{chipMsg}</span>
          )}
        </div>
      )}
    </div>
  );
}

/* ── FULL-WIDTH SCENE 2: Dynamic Corner-to-Corner Rockets + Fireworks (New Year / Diwali / Xmas / Sale / Tricolor) ── */
function FullWidthRocketFireworksNY({
  variant = "hero_overlay",
  festivalTheme = "new_year",
  speedSec = 8,
  headlineText = "",
  bannerText = "",
  ctaUrl = "",
}) {
  const cfg = getThemeCfg(festivalTheme);
  const isStrip = variant === "strip";
  const effSpeed = `${Math.min(20, Math.max(5, Number(speedSec) || 8))}s`;
  const title = (headlineText || "").trim() || cfg.headline;
  const msg = (bannerText || "").trim() || cfg.subtext;

  if (isStrip) {
    return (
      <div className="sk-fw-rocket-strip" style={{ "--sk-anim-speed": effSpeed }} aria-hidden="true">
        <span className="sk-fw-strip-rocket-l"><RocketFireworkBurst scale={0.5} /></span>
        <span className="sk-fw-strip-rocket-r"><RocketFireworkBurst scale={0.5} /></span>
      </div>
    );
  }

  return (
    <div
      className={variant === "preview" ? "sk-fw-sky sk-fw-sky--preview" : "sk-fw-sky"}
      style={{
        "--sk-anim-speed": effSpeed,
        ...(variant === "preview" ? { background: cfg.bg } : {}),
      }}
      aria-hidden={!ctaUrl}
    >
      {/* Rocket 1: Bottom-Left corner -> Top-Right corner */}
      <div className="sk-fw-rocket-path-1" aria-hidden="true">
        <svg width="46" height="58" viewBox="0 0 46 58" fill="none">
          <path d="M18 38 L23 57 L28 38 Z" fill="#f97316" className="sk-rocket-flame-flicker" />
          <path d="M20.5 38 L23 50 L25.5 38 Z" fill="#fef08a" className="sk-rocket-flame-flicker" />
          <rect x="17" y="14" width="12" height="24" rx="4" fill={cfg.bursts[0][1]} stroke="#fde047" strokeWidth="1.6" />
          <rect x="17" y="23" width="12" height="5" fill="#fde047" />
          <path d="M15 16 L23 2 L31 16 Z" fill="#fbbf24" />
          <path d="M17 30 L10 38 L17 38 Z" fill="#ef4444" />
          <path d="M29 30 L36 38 L29 38 Z" fill="#ef4444" />
        </svg>
      </div>

      {/* Rocket 2: Bottom-Right corner -> Top-Center */}
      <div className="sk-fw-rocket-path-2" aria-hidden="true">
        <svg width="40" height="50" viewBox="0 0 46 58" fill="none">
          <path d="M18 38 L23 57 L28 38 Z" fill="#f97316" className="sk-rocket-flame-flicker" />
          <path d="M20.5 38 L23 50 L25.5 38 Z" fill="#fef08a" className="sk-rocket-flame-flicker" />
          <rect x="17" y="14" width="12" height="24" rx="4" fill={cfg.bursts[2][0]} stroke="#fde047" strokeWidth="1.6" />
          <rect x="17" y="23" width="12" height="5" fill="#fde047" />
          <path d="M15 16 L23 2 L31 16 Z" fill="#fbbf24" />
          <path d="M17 30 L10 38 L17 38 Z" fill="#ef4444" />
          <path d="M29 30 L36 38 L29 38 Z" fill="#ef4444" />
        </svg>
      </div>

      {/* Multi-color Firework Bursts matched to festival theme */}
      {[
        { cls: "sk-fw-burst-1", c1: cfg.bursts[0][0], c2: cfg.bursts[0][1] },
        { cls: "sk-fw-burst-2", c1: cfg.bursts[1][0], c2: cfg.bursts[1][1] },
        { cls: "sk-fw-burst-3", c1: cfg.bursts[2][0], c2: cfg.bursts[2][1] },
      ].map((b) => (
        <svg key={b.cls} className={`sk-fw-burst ${b.cls}`} viewBox="0 0 120 120" fill="none" aria-hidden="true">
          {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg, idx) => {
            const rad = (deg * Math.PI) / 180;
            return (
              <g key={deg}>
                <line
                  x1={60 + Math.cos(rad) * 10}
                  y1={60 + Math.sin(rad) * 10}
                  x2={60 + Math.cos(rad) * (idx % 2 === 0 ? 50 : 38)}
                  y2={60 + Math.sin(rad) * (idx % 2 === 0 ? 50 : 38)}
                  stroke={idx % 2 === 0 ? b.c1 : b.c2}
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
                <circle
                  cx={60 + Math.cos(rad) * (idx % 2 === 0 ? 54 : 42)}
                  cy={60 + Math.sin(rad) * (idx % 2 === 0 ? 54 : 42)}
                  r="3.2"
                  fill={idx % 2 === 0 ? "#fffbeb" : b.c1}
                />
              </g>
            );
          })}
          <circle cx="60" cy="60" r="9" fill="#fef08a" opacity="0.9" />
        </svg>
      ))}

      {/* Diwali Diyas glowing along the bottom edge of the hero banner */}
      {cfg.showDiyas && (
        <div className="sk-fw-diya-row" aria-hidden="true">
          {Array.from({ length: variant === "preview" ? 5 : 9 }).map((_, i) => (
            <MiniDiya key={i} scale={variant === "preview" ? 0.72 : 1.0} />
          ))}
        </div>
      )}

      {/* Dynamic Greeting Title + Offer Pill revealed right when rockets burst */}
      <div className="sk-fw-reveal-msg">
        <div className="sk-fw-reveal-title" style={{ color: cfg.titleColor }}>{title}</div>
        {ctaUrl ? (
          <a href={ctaUrl} style={{ pointerEvents: "auto", background: cfg.pillBg }} className="sk-fw-reveal-sub">
            {msg}
          </a>
        ) : (
          <div style={{ background: cfg.pillBg }} className="sk-fw-reveal-sub">{msg}</div>
        )}
      </div>
    </div>
  );
}

/* ── FULL-WIDTH SCENE 3: Animated Holi Pichkari Streams + Gulal Color Splashes + Dynamic Greeting ── */
function FullWidthHoliPichkari({
  variant = "hero_overlay",
  speedSec = 7,
  headlineText = "",
  bannerText = "",
  ctaUrl = "",
}) {
  const isStrip = variant === "strip";
  const effSpeed = `${Math.min(18, Math.max(4, Number(speedSec) || 7))}s`;
  const title = (headlineText || "").trim() || FESTIVAL_THEME_CONFIG.holi.headline;
  const msg = (bannerText || "").trim() || FESTIVAL_THEME_CONFIG.holi.subtext;

  if (isStrip) {
    return (
      <div className="sk-fw-rocket-strip" style={{ "--sk-anim-speed": effSpeed }} aria-hidden="true">
        {GULAL_DOTS.map((col, idx) => (
          <span
            key={idx}
            className="sk-holi-splash-dot"
            style={{
              left: `${10 + idx * 16}%`,
              background: col,
              animationDelay: `${idx * 0.45}s`,
            }}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      className={variant === "preview" ? "sk-fw-sky sk-fw-sky--preview" : "sk-fw-sky"}
      style={{
        "--sk-anim-speed": effSpeed,
        ...(variant === "preview" ? { background: FESTIVAL_THEME_CONFIG.holi.bg } : {}),
      }}
      aria-hidden={!ctaUrl}
    >
      {/* Left Pichkari spraying vibrant rainbow color stream toward center-right! */}
      <div className="sk-holi-pichkari sk-holi-pichkari-left" aria-hidden="true">
        <svg width={variant === "preview" ? 56 : 92} height={variant === "preview" ? 28 : 44} viewBox="0 0 92 44" fill="none">
          <rect x="6" y="16" width="14" height="12" rx="4" fill="#f59e0b" />
          <rect x="18" y="10" width="48" height="24" rx="6" fill="#ec4899" stroke="#fde047" strokeWidth="2.5" />
          <rect x="30" y="10" width="10" height="24" fill="#22d3ee" />
          <rect x="48" y="10" width="10" height="24" fill="#fde047" />
          <path d="M66 17 L88 22 L66 27 Z" fill="#f59e0b" stroke="#fffbeb" strokeWidth="1.5" />
        </svg>
        <div className="sk-holi-stream sk-holi-stream-l" />
      </div>

      {/* Right Pichkari spraying cyan/green/gold stream toward center-left! */}
      <div className="sk-holi-pichkari sk-holi-pichkari-right" aria-hidden="true">
        <svg width={variant === "preview" ? 56 : 92} height={variant === "preview" ? 28 : 44} viewBox="0 0 92 44" fill="none" style={{ transform: "scaleX(-1)" }}>
          <rect x="6" y="16" width="14" height="12" rx="4" fill="#22c55e" />
          <rect x="18" y="10" width="48" height="24" rx="6" fill="#06b6d4" stroke="#fde047" strokeWidth="2.5" />
          <rect x="30" y="10" width="10" height="24" fill="#f472b6" />
          <rect x="48" y="10" width="10" height="24" fill="#fde047" />
          <path d="M66 17 L88 22 L66 27 Z" fill="#22c55e" stroke="#fffbeb" strokeWidth="1.5" />
        </svg>
        <div className="sk-holi-stream sk-holi-stream-r" />
      </div>

      {/* Bursting pastel Gulal clouds across the banner sky */}
      {[
        { cls: "sk-holi-cloud-1", bg: "#f472b6" },
        { cls: "sk-holi-cloud-2", bg: "#fde047" },
        { cls: "sk-holi-cloud-3", bg: "#22d3ee" },
        { cls: "sk-holi-cloud-4", bg: "#4ade80" },
        { cls: "sk-holi-cloud-5", bg: "#fb923c" },
      ].map((c) => (
        <span key={c.cls} className={`sk-holi-cloud ${c.cls}`} style={{ background: c.bg }} aria-hidden="true" />
      ))}

      {/* Dynamic Holi Title + Offer Pill */}
      <div className="sk-fw-reveal-msg">
        <div className="sk-fw-reveal-title" style={{ color: "#fef08a" }}>{title}</div>
        {ctaUrl ? (
          <a href={ctaUrl} style={{ pointerEvents: "auto", background: FESTIVAL_THEME_CONFIG.holi.pillBg }} className="sk-fw-reveal-sub">
            {msg}
          </a>
        ) : (
          <div style={{ background: FESTIVAL_THEME_CONFIG.holi.pillBg }} className="sk-fw-reveal-sub">{msg}</div>
        )}
      </div>
    </div>
  );
}

export function getAnimationPlacements(anim = {}) {
  if (Array.isArray(anim.layers) && anim.layers.length > 0) {
    return Array.from(new Set(anim.layers.filter((l) => l && l.enabled !== false).map((l) => l.placement)));
  }
  if (Array.isArray(anim.placements) && anim.placements.length > 0) {
    return anim.placements;
  }
  if (anim.cartoon_position === "strip") return ["strip"];
  if (anim.cartoon_position === "hero_bottom") return ["hero_bottom"];
  if (anim.cartoon_position === "both") return ["strip", "hero_bottom"];
  return [];
}

export function getAnimationLayersForPlacement(anim = {}, placement = "strip") {
  if (!anim) return [];
  if (Array.isArray(anim.layers) && anim.layers.length > 0) {
    return anim.layers.filter((l) => l && l.enabled !== false && l.placement === placement);
  }
  if (!anim.cartoon_enabled) return [];
  if (!getAnimationPlacements(anim).includes(placement)) return [];
  return [
    {
      id: `legacy_${placement}`,
      source_type: anim.source_type || "preset",
      preset: anim.cartoon_preset || "solar_tech_walk",
      custom_asset_url: anim.custom_asset_url || "",
      custom_asset_type: anim.custom_asset_type || "image",
      placement,
      motion_mode: anim.motion_mode || "walk_across",
      size_px: anim.size_px || (placement === "strip" ? 32 : 56),
      speed_sec: anim.speed_sec || 20,
      pos_x_pct: anim.pos_x_pct ?? 50,
      pos_y_mode: anim.pos_y_mode || "bottom",
      pos_y_offset_px: anim.pos_y_offset_px ?? 0,
      flip_x: Boolean(anim.flip_x),
      festival_theme: anim.festival_theme || "new_year",
      headline_text: "",
      banner_text: "",
      cta_url: "",
    },
  ];
}

const FIXED_CORNER_MODES = new Set([
  "corner_bl",
  "corner_br",
  "corner_tl",
  "corner_tr",
  "diag_bl_to_tr",
  "diag_br_to_tl",
]);

export default function SolarCartoonRunner({
  preset = "none",
  sourceType = "preset",
  customAssetUrl = "",
  customAssetType = "image",
  motionMode = "walk_across",
  sizePx = 56,
  speedSec = 20,
  posXPct = 50,
  posYMode = "bottom",
  posYOffsetPx = 0,
  flipX = false,
  festivalTheme = "new_year",
  headlineText = "",
  bannerText = "",
  ctaUrl = "",
  variant = "strip",
  className = "",
}) {
  const isCustom = sourceType === "custom_upload" && Boolean(customAssetUrl);
  if (!isCustom && preset === "full_width_solar_xmas_crew") {
    return (
      <FullWidthSolarXmasCrew
        variant={variant}
        festivalTheme={festivalTheme}
        speedSec={speedSec}
        headlineText={headlineText}
        bannerText={bannerText}
        ctaUrl={ctaUrl}
      />
    );
  }
  if (!isCustom && preset === "full_width_rocket_fireworks_ny") {
    return (
      <FullWidthRocketFireworksNY
        variant={variant}
        festivalTheme={festivalTheme}
        speedSec={speedSec}
        headlineText={headlineText}
        bannerText={bannerText}
        ctaUrl={ctaUrl}
      />
    );
  }
  if (!isCustom && preset === "full_width_holi_pichkari") {
    return (
      <FullWidthHoliPichkari
        variant={variant}
        speedSec={speedSec}
        headlineText={headlineText}
        bannerText={bannerText}
        ctaUrl={ctaUrl}
      />
    );
  }
  if (!isCustom && (!preset || preset === "none")) return null;

  const isOverlay = variant === "hero_overlay";
  const effSize =
    variant === "strip"
      ? Math.min(36, Math.max(24, Number(sizePx) || 32))
      : Math.min(160, Math.max(28, Number(sizePx) || 56));
  const scale = variant === "strip" ? 0.72 : variant === "preview" ? 0.85 : Math.max(0.85, Math.min(1.8, effSize / 44));

  const usePreviewDiag = variant === "preview" && (motionMode === "diag_bl_to_tr" || motionMode === "diag_br_to_tl");
  const modeClass =
    motionMode === "walk_across"
      ? (variant === "preview" ? "sk-anim-mode-walk_across--preview" : "sk-anim-mode-walk_across")
      : usePreviewDiag
        ? `sk-anim-mode-${motionMode}--preview`
        : `sk-anim-mode-${motionMode}`;

  const xPct = Math.min(95, Math.max(0, Number.isFinite(Number(posXPct)) ? Number(posXPct) : 50));
  const yMode = ["top", "center", "bottom"].includes(posYMode) ? posYMode : "bottom";
  const rawYOffset = Math.min(40, Math.max(-40, Number.isFinite(Number(posYOffsetPx)) ? Number(posYOffsetPx) : 0));
  const effYOffset = variant === "strip" ? Math.max(-16, Math.min(16, rawYOffset)) : rawYOffset;

  const runnerStyle = {};
  if (!FIXED_CORNER_MODES.has(motionMode)) {
    if (yMode === "top") {
      runnerStyle.top = `${effYOffset}px`;
      runnerStyle.bottom = "auto";
    } else if (yMode === "center") {
      runnerStyle.top = `calc(50% + ${effYOffset}px)`;
      runnerStyle.bottom = "auto";
      runnerStyle.marginTop = `${-effSize / 2}px`;
    } else {
      runnerStyle.bottom = `${-effYOffset}px`;
      runnerStyle.top = "auto";
    }
  }
  if (motionMode === "custom_pos") {
    runnerStyle.left = `${xPct}%`;
    runnerStyle.right = "auto";
    runnerStyle.transform = `translateX(-${xPct}%)`;
  }

  const renderVisual = () => {
    if (isCustom) {
      if (customAssetType === "video" || /\.webm(\?|$)/i.test(customAssetUrl)) {
        return <video src={customAssetUrl} autoPlay muted loop playsInline style={{ height: `${effSize}px`, width: "auto", objectFit: "contain" }} aria-hidden="true" />;
      }
      return <img src={customAssetUrl} alt="" loading="lazy" style={{ height: `${effSize}px`, width: "auto", objectFit: "contain" }} aria-hidden="true" />;
    }
    if (preset === "rooftop_installers") return <RooftopInstallerCrew scale={scale} />;
    if (preset === "solar_delivery_crew") return <SolarDeliveryVan scale={scale} />;
    if (preset === "rocket_firework_burst") return <RocketFireworkBurst scale={scale} />;
    return <TechWithPanel scale={scale} />;
  };

  const badgeText = bannerText || headlineText;
  const badgeEl = badgeText ? (
    ctaUrl ? (
      <a
        href={ctaUrl}
        style={{ pointerEvents: "auto", background: getThemeCfg(festivalTheme).pillBg }}
        className="px-2.5 py-1 rounded-full border border-amber-300 text-amber-50 font-black text-[10px] sm:text-xs shadow-lg whitespace-nowrap"
      >
        {badgeText}
      </a>
    ) : (
      <span
        style={{ background: getThemeCfg(festivalTheme).pillBg }}
        className="px-2.5 py-1 rounded-full border border-amber-300 text-amber-50 font-black text-[10px] sm:text-xs shadow-lg whitespace-nowrap"
      >
        {badgeText}
      </span>
    )
  ) : null;

  const wrapperClass =
    variant === "strip"
      ? "sk-cartoon-strip-overlay"
      : isOverlay
        ? "sk-hero-anim-overlay"
        : "sk-cartoon-track";

  const trackHeight =
    variant === "strip" || isOverlay
      ? undefined
      : { height: `${Math.max(52, effSize + 14 + Math.abs(effYOffset))}px` };

  return (
    <div
      className={`${wrapperClass} ${className}`}
      style={{
        ...trackHeight,
        "--sk-anim-speed": `${Math.min(40, Math.max(4, Number(speedSec) || 14))}s`,
      }}
      aria-hidden={!ctaUrl}
    >
      <div className={`sk-cartoon-runner ${modeClass}`} style={runnerStyle}>
        <span className="inline-flex items-center gap-1.5" style={flipX ? { transform: "scaleX(-1)" } : undefined}>
          {renderVisual()}
        </span>
        {badgeEl}
      </div>
    </div>
  );
}

const isFullScenePreset = (l) =>
  l &&
  l.source_type !== "custom_upload" &&
  (
    l.preset === "full_width_solar_xmas_crew" ||
    l.preset === "full_width_rocket_fireworks_ny" ||
    l.preset === "full_width_holi_pichkari"
  );

export function FestivalAnimationLayerSet({ anim, placement, variant }) {
  const layers = getAnimationLayersForPlacement(anim, placement);
  if (!layers.length) return null;
  const isOverlay = placement === "hero_overlay" || variant === "hero_overlay";
  const isStrip = placement === "strip" || variant === "strip";
  const fullSceneLayers = layers.filter(isFullScenePreset);
  const runnerLayers = layers.filter((l) => !isFullScenePreset(l));

  if (isOverlay || isStrip) {
    return (
      <>
        {layers.map((l, i) => (
          <SolarCartoonRunner
            key={l.id || `${placement}_${i}`}
            preset={l.preset}
            sourceType={l.source_type || "preset"}
            customAssetUrl={l.custom_asset_url || ""}
            customAssetType={l.custom_asset_type || "image"}
            motionMode={l.motion_mode || "walk_across"}
            sizePx={l.size_px || (isStrip ? 32 : 64)}
            speedSec={l.speed_sec || 14}
            posXPct={l.pos_x_pct ?? 50}
            posYMode={l.pos_y_mode || "bottom"}
            posYOffsetPx={l.pos_y_offset_px ?? 0}
            flipX={Boolean(l.flip_x)}
            festivalTheme={l.festival_theme || "new_year"}
            headlineText={l.headline_text || ""}
            bannerText={l.banner_text || ""}
            ctaUrl={l.cta_url || ""}
            variant={isStrip ? "strip" : "hero_overlay"}
          />
        ))}
      </>
    );
  }

  return (
    <div style={{ position: "relative", width: "100%", overflow: "hidden" }}>
      {fullSceneLayers.map((l, i) => (
        <SolarCartoonRunner
          key={l.id || `full_${placement}_${i}`}
          preset={l.preset}
          sourceType={l.source_type || "preset"}
          speedSec={l.speed_sec || 18}
          festivalTheme={l.festival_theme || "new_year"}
          headlineText={l.headline_text || ""}
          bannerText={l.banner_text || ""}
          ctaUrl={l.cta_url || ""}
          variant={variant || placement}
        />
      ))}
      {runnerLayers.length > 0 && (
        <div
          style={{
            position: fullSceneLayers.length > 0 ? "absolute" : "relative",
            inset: fullSceneLayers.length > 0 ? 0 : undefined,
            height: fullSceneLayers.length > 0
              ? "100%"
              : `${Math.min(180, Math.max(52, ...runnerLayers.map((l) => (Number(l.size_px) || 56) + 14 + Math.abs(Number(l.pos_y_offset_px) || 0))))}px`,
            width: "100%",
            overflow: "hidden",
            pointerEvents: "none",
          }}
        >
          {runnerLayers.map((l, i) => (
            <SolarCartoonRunner
              key={l.id || `run_${placement}_${i}`}
              preset={l.preset}
              sourceType={l.source_type || "preset"}
              customAssetUrl={l.custom_asset_url || ""}
              customAssetType={l.custom_asset_type || "image"}
              motionMode={l.motion_mode || "walk_across"}
              sizePx={l.size_px || 56}
              speedSec={l.speed_sec || 14}
              posXPct={l.pos_x_pct ?? 50}
              posYMode={l.pos_y_mode || "bottom"}
              posYOffsetPx={l.pos_y_offset_px ?? 0}
              flipX={Boolean(l.flip_x)}
              festivalTheme={l.festival_theme || "new_year"}
              headlineText={l.headline_text || ""}
              bannerText={l.banner_text || ""}
              ctaUrl={l.cta_url || ""}
              variant="hero_overlay"
            />
          ))}
        </div>
      )}
    </div>
  );
}
