import { useEffect } from "react";

const DEFAULT_SITE_URL = "https://solarkits.in";
const DEFAULT_TITLE = "SolarKits India — Buy Certified Solar Kits Online";
const DEFAULT_DESCRIPTION =
  "India's premier platform for certified, pre-engineered On-Grid, Off-Grid, and Hybrid solar kits ready for homes, businesses, and EPCs across India.";
const DEFAULT_IMAGE = "/og-image.jpg";

function upsertMeta(attrName, attrValue, content) {
  if (!content) return;
  let el = document.head.querySelector(`meta[${attrName}="${attrValue}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLink(rel, href) {
  if (!href) return;
  let el = document.head.querySelector(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

function removeLink(rel) {
  const el = document.head.querySelector(`link[rel="${rel}"]`);
  if (el) el.remove();
}

export default function Seo({
  title = DEFAULT_TITLE,
  description = DEFAULT_DESCRIPTION,
  path = "/",
  image = DEFAULT_IMAGE,
  noindex = false,
}) {
  useEffect(() => {
    const siteUrl = (import.meta.env.VITE_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, "");
    const normalizedPath = path ? (path.startsWith("/") ? path : `/${path}`) : "/";
    const url = `${siteUrl}${normalizedPath}`;
    const imageUrl = image?.startsWith("http")
      ? image
      : `${siteUrl}${image?.startsWith("/") ? image : `/${image || "og-image.jpg"}`}`;

    document.title = title;

    upsertMeta("name", "description", description);
    upsertMeta("name", "robots", noindex ? "noindex, follow" : "index, follow");

    if (noindex) {
      removeLink("canonical");
    } else {
      upsertLink("canonical", url);
    }

    upsertMeta("property", "og:type", "website");
    upsertMeta("property", "og:site_name", "SolarKits India");
    upsertMeta("property", "og:title", title);
    upsertMeta("property", "og:description", description);
    upsertMeta("property", "og:url", url);
    upsertMeta("property", "og:image", imageUrl);

    upsertMeta("name", "twitter:card", "summary_large_image");
    upsertMeta("name", "twitter:title", title);
    upsertMeta("name", "twitter:description", description);
    upsertMeta("name", "twitter:image", imageUrl);
  }, [title, description, path, image, noindex]);

  return null;
}
