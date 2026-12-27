import type { Metadata } from "next";
import { siteUrl, staticDemo } from "@/lib/demo";

/** The hosted demo's meta description, also used for its preview cards. */
export const DEMO_DESCRIPTION =
  "Argus Sightline, the survey workspace for argus-survey: ground, DTM/DSM, contours and a stockpile volume from public USGS LiDAR, replayed from a recorded run.";

const IMAGE = "/og.png";
const IMAGE_ALT =
  "Argus Sightline in dark mode: a LiDAR terrain model of an aggregate yard with contours and a stockpile polygon, beside the job's steps and the stockpile volume settings";

/**
 * Link preview tags (Open Graph, X/Twitter card) for the hosted demo. Crawlers don't run JS, so these must be in
 * the exported HTML; Next writes them from metadata. The demo's origin is siteUrl(), set by next.config.ts at build
 * time and empty in the live build: that one is self-hosted at an address we don't know, so it gets none. og:url and
 * the canonical link are "./", which Next resolves against each page's own path (with the trailing slash the static
 * export uses). public/og.png is the 1200x630 card image.
 */
export function previewMetadata(title: string, description: string): Metadata {
  const origin = siteUrl();
  if (!staticDemo() || !origin) return {};
  return {
    metadataBase: new URL(origin),
    alternates: { canonical: "./" },
    openGraph: {
      type: "website",
      siteName: "Dragonhound Labs",
      title,
      description,
      url: "./",
      images: [{ url: IMAGE, width: 1200, height: 630, alt: IMAGE_ALT }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [{ url: IMAGE, alt: IMAGE_ALT }],
    },
  };
}
