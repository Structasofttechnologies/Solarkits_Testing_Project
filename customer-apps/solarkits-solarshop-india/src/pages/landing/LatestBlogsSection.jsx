import { useEffect, useState, useRef } from "react";
import axios from "axios";
import { FiArrowRight, FiBookOpen, FiCalendar, FiChevronLeft, FiChevronRight, FiClock } from "react-icons/fi";

const getBaseUrl = () => {
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "");
  }
  return import.meta.env.VITE_BACKEND_URL || "http://localhost:5000";
};

const API_BASE = getBaseUrl();

const formatBlogDate = (dateStr) => {
  if (!dateStr) return "";
  try {
    return new Date(dateStr).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "";
  }
};

export default function LatestBlogsSection() {
  const [blogs, setBlogs] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const trackRef = useRef(null);

  useEffect(() => {
    let active = true;
    axios
      .get(`${API_BASE}/api/public/blogs?limit=6`)
      .then((res) => {
        if (!active) return;
        const items = res?.data?.data?.items;
        if (Array.isArray(items)) {
          setBlogs(items.slice(0, 6));
        }
      })
      .catch(() => {
        // Silent fail so landing page stays fast even if backend is offline
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSlide = (direction) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(320, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  if (!loaded || blogs.length === 0) {
    return null;
  }

  return (
    <section
      id="latest-blogs"
      aria-labelledby="latest-blogs-heading"
      style={{
        background: "linear-gradient(180deg, #f8fafc 0%, #ffffff 100%)",
        padding: "76px 24px",
        borderTop: "1px solid #e2e8f0",
      }}
    >
      <div style={{ maxWidth: "1280px", margin: "0 auto" }}>
        {/* Header Row */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "flex-end",
            justifyContent: "space-between",
            gap: "20px",
            marginBottom: "36px",
          }}
        >
          <div>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "6px 14px",
                borderRadius: "999px",
                background: "rgba(37, 56, 128, 0.08)",
                color: "#253880",
                fontSize: "0.78rem",
                fontWeight: 700,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                marginBottom: "12px",
              }}
            >
              <FiBookOpen /> Solar Knowledge Hub
            </span>
            <h2
              id="latest-blogs-heading"
              style={{
                margin: 0,
                fontSize: "clamp(1.75rem, 3vw, 2.35rem)",
                fontWeight: 800,
                color: "#0f172a",
                letterSpacing: "-0.02em",
                lineHeight: 1.2,
              }}
            >
              Latest Solar Insights &amp; EPC Guides
            </h2>
            <p
              style={{
                margin: "10px 0 0",
                color: "#475569",
                fontSize: "1rem",
                maxWidth: "620px",
                lineHeight: 1.6,
              }}
            >
              Practical engineering guides, kit sizing insights, serviceability updates, and GST billing checklists for solar EPCs and businesses.
            </p>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            {blogs.length > 3 && (
              <>
                <button
                  type="button"
                  onClick={() => handleSlide(-1)}
                  aria-label="Previous blog posts"
                  style={{
                    width: "40px",
                    height: "40px",
                    borderRadius: "999px",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: "#0f172a",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                >
                  <FiChevronLeft size={18} />
                </button>
                <button
                  type="button"
                  onClick={() => handleSlide(1)}
                  aria-label="Next blog posts"
                  style={{
                    width: "40px",
                    height: "40px",
                    borderRadius: "999px",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: "#0f172a",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                >
                  <FiChevronRight size={18} />
                </button>
              </>
            )}

            <a
              href="/blog"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "10px 18px",
                borderRadius: "999px",
                background: "#253880",
                color: "#ffffff",
                fontSize: "0.9rem",
                fontWeight: 700,
                textDecoration: "none",
                whiteSpace: "nowrap",
              }}
            >
              View All Blogs <FiArrowRight size={16} />
            </a>
          </div>
        </div>

        {/* Fixed-height Horizontal Slider Track (CLS-safe) */}
        <div
          ref={trackRef}
          style={{
            display: "grid",
            gridAutoFlow: "column",
            gridAutoColumns: "minmax(290px, calc((100% - 48px) / 3))",
            gap: "24px",
            overflowX: "auto",
            scrollSnapType: "x mandatory",
            paddingBottom: "8px",
            scrollbarWidth: "thin",
          }}
        >
          {blogs.map((post) => {
            const href = `/blog/${encodeURIComponent(post.slug)}`;
            const coverUrl = post.coverImage?.url || "";
            const coverAlt = post.coverImage?.alt || post.title;
            return (
              <a
                key={post._id || post.slug}
                href={href}
                style={{
                  scrollSnapAlign: "start",
                  display: "flex",
                  flexDirection: "column",
                  minHeight: "410px",
                  background: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: "18px",
                  overflow: "hidden",
                  textDecoration: "none",
                  color: "inherit",
                  boxShadow: "0 6px 24px rgba(15, 23, 42, 0.05)",
                  transition: "transform 0.2s ease, box-shadow 0.2s ease",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = "translateY(-4px)";
                  e.currentTarget.style.boxShadow = "0 14px 32px rgba(37, 56, 128, 0.12)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = "translateY(0)";
                  e.currentTarget.style.boxShadow = "0 6px 24px rgba(15, 23, 42, 0.05)";
                }}
              >
                <div
                  style={{
                    width: "100%",
                    aspectRatio: "16 / 9",
                    height: "200px",
                    background: "linear-gradient(135deg, #e2e8f0, #f1f5f9)",
                    overflow: "hidden",
                    flexShrink: 0,
                  }}
                >
                  {coverUrl ? (
                    <img
                      src={coverUrl}
                      alt={coverAlt}
                      loading="lazy"
                      width={640}
                      height={360}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        display: "block",
                      }}
                    />
                  ) : null}
                </div>

                <div
                  style={{
                    padding: "20px",
                    display: "flex",
                    flexDirection: "column",
                    flex: 1,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      fontSize: "0.75rem",
                      color: "#64748b",
                      marginBottom: "10px",
                    }}
                  >
                    <span
                      style={{
                        background: "#eff6ff",
                        color: "#1d4ed8",
                        fontWeight: 700,
                        padding: "3px 10px",
                        borderRadius: "999px",
                      }}
                    >
                      {post.category || "Solar Guides"}
                    </span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                      <FiClock size={12} /> {post.readTimeMinutes || 3} min read
                    </span>
                  </div>

                  <h3
                    style={{
                      margin: "0 0 8px",
                      fontSize: "1.1rem",
                      fontWeight: 700,
                      color: "#0f172a",
                      lineHeight: 1.4,
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {post.title}
                  </h3>

                  <p
                    style={{
                      margin: "0 0 16px",
                      fontSize: "0.9rem",
                      color: "#475569",
                      lineHeight: 1.55,
                      flex: 1,
                      display: "-webkit-box",
                      WebkitLineClamp: 3,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {post.excerpt}
                  </p>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingTop: "12px",
                      borderTop: "1px solid #f1f5f9",
                      fontSize: "0.82rem",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "#64748b" }}>
                      <FiCalendar size={13} /> {formatBlogDate(post.publishedAt)}
                    </span>
                    <span style={{ color: "#253880", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: "4px" }}>
                      Read Article <FiArrowRight size={14} />
                    </span>
                  </div>
                </div>
              </a>
            );
          })}
        </div>
      </div>
    </section>
  );
}
