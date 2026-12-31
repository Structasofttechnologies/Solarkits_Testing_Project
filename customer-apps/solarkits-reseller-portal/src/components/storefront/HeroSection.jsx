import { useEffect, useState } from "react";
import SolarCartoonRunner, { FestivalAnimationLayerSet, getAnimationLayersForPlacement, getAnimationPlacements } from "./SolarCartoonRunner";
import "../../styles/festivalAnimations.css";

// Replace this with any YouTube URL or 11-character video ID.
const DEFAULT_YOUTUBE_SOURCE =
  "https://youtu.be/EE_lzTCuOH0?si=OIF4sGNgzh8lSONA";

/** Extracts a YouTube video ID from standard, short, embed, or Shorts URLs. */
export function extractYouTubeId(urlOrId) {
  if (!urlOrId) return "";

  const value = urlOrId.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(value)) return value;

  const match = value.match(
    /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/))([\w-]{11})/
  );

  return match ? match[1] : "";
}

export default function HeroSection({ videoConfig }) {
  const [festPayload, setFestPayload] = useState(() => (typeof window !== "undefined" ? window.__skActiveFestival || null : null));

  useEffect(() => {
    const onFest = (e) => setFestPayload(e.detail || null);
    window.addEventListener("sk:active-festival", onFest);
    return () => window.removeEventListener("sk:active-festival", onFest);
  }, []);

  if (videoConfig && videoConfig.enabled === false) return null;

  const festCamp = festPayload?.active ? festPayload.campaign : null;
  const festBanner = festCamp?.banners?.enabled ? festCamp.banners?.sites?.franchise : null;
  const festAnim = festCamp?.animation || {};
  const showHeroCartoon = getAnimationLayersForPlacement(festAnim, "hero_bottom").length > 0;
  const heroOverlayEl = <FestivalAnimationLayerSet anim={festAnim} placement="hero_overlay" variant="hero_overlay" />;

  const rawSource = videoConfig?.youtube_url || videoConfig?.video_id || DEFAULT_YOUTUBE_SOURCE;
  const videoId = extractYouTubeId(rawSource) || "EE_lzTCuOH0";

  const festBannerEl = festBanner?.image_url ? (
    <div className="relative w-full overflow-hidden rounded-2xl bg-[#0d1e3a] shadow-xl ring-1 ring-slate-900/10 sm:rounded-3xl">
      <a href={festBanner.cta_url || "#onboarding"} className="block w-full">
        <img
          src={festBanner.image_url}
          alt={festBanner.alt || festCamp.name || "Festival Offer Banner"}
          className="w-full h-auto max-h-[560px] object-cover block"
        />
      </a>
      {heroOverlayEl}
    </div>
  ) : null;

  if (!videoId && !festBannerEl) return null;

  return (
    <section
      id="hero"
      style={{ marginTop: "var(--sk-strip-height, 0px)" }}
      className="w-full bg-white px-4 pt-20 pb-6 sm:px-6 sm:pt-24 sm:pb-8 lg:px-8"
    >
      <div className="mx-auto w-full max-w-7xl space-y-5">
        {festBannerEl}
        {!(festBannerEl && festCamp?.banners?.display_mode === "replace_hero") && videoId && (
          <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-xl ring-1 ring-slate-900/10 sm:rounded-3xl sm:shadow-2xl">
            <iframe
              className="h-full w-full border-0"
              src={`https://www.youtube-nocookie.com/embed/${videoId}?controls=1&rel=0&playsinline=1`}
              title="YouTube video player"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              loading="eager"
              referrerPolicy="strict-origin-when-cross-origin"
            />
            {!festBannerEl && heroOverlayEl}
          </div>
        )}
        {showHeroCartoon && (
          <div className="overflow-hidden rounded-xl bg-gradient-to-r from-[#0d1e3a] via-[#1e3a8a] to-[#0d1e3a]">
            <FestivalAnimationLayerSet anim={festAnim} placement="hero_bottom" variant="hero" />
          </div>
        )}
      </div>
    </section>
  );
}