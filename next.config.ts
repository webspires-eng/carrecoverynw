import type { NextConfig } from "next";
import { AREA_REDIRECTS } from "./src/lib/areaRedirects";

const CANONICAL_HOST = "www.cartowingnearme.co.uk";

const nextConfig: NextConfig = {
  trailingSlash: false,
  async redirects() {
    return [
      // Replaced area pages, from /areas/<old> or /area/<old>. First, so the
      // general rules below can't add a second hop. The non-www rule must come
      // before the plain one, which would stay on the non-www host.
      ...AREA_REDIRECTS.flatMap(({ from, to }) => [
        {
          source: `/:section(areas?)/${from}`,
          has: [{ type: 'host' as const, value: 'cartowingnearme.co.uk' }],
          destination: `https://${CANONICAL_HOST}/areas/${to}`,
          permanent: true,
        },
        {
          source: `/:section(areas?)/${from}`,
          destination: `/areas/${to}`,
          permanent: true,
        },
      ]),
      // More-specific rules first so they short-circuit the generic apex→www rule.
      // Without these, apex/area/X → www/area/X → /areas/X is two hops.
      {
        source: '/area',
        has: [{ type: 'host', value: 'cartowingnearme.co.uk' }],
        destination: `https://${CANONICAL_HOST}/areas`,
        permanent: true,
      },
      {
        source: '/area/:path*',
        has: [{ type: 'host', value: 'cartowingnearme.co.uk' }],
        destination: `https://${CANONICAL_HOST}/areas/:path*`,
        permanent: true,
      },
      // Canonical host: apex → www in a single 301 for everything else.
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'cartowingnearme.co.uk' }],
        destination: `https://${CANONICAL_HOST}/:path*`,
        permanent: true,
      },
      // Same-host content moves (only fire when already on www).
      {
        source: '/index.php',
        destination: '/',
        permanent: true,
      },
      {
        source: '/area',
        destination: '/areas',
        permanent: true,
      },
      {
        source: '/area/:path*',
        destination: '/areas/:path*',
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/_next/static/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      // Keep API responses, including the /api/og social images, out of search.
      // This must be a header: an image can't hold a robots meta tag. Don't
      // also disallow these URLs in robots.txt, or Google can't see the header
      // and social networks that obey robots.txt can't fetch the images.
      // https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag
      {
        source: '/api/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
      // A confirmation page, not something to land on from search.
      {
        source: '/booking/thank-you',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
      // NOTE: We intentionally do NOT set a manual Cache-Control on /areas/:slug*.
      // Those pages are statically prerendered (revalidate = false) and Vercel sets
      // the correct long-lived cache headers automatically. A manual
      // stale-while-revalidate here would fight Next's ISR cache and drive
      // unnecessary background revalidations (= ISR writes).
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'storage.googleapis.com',
      },
    ],
  },
};

export default nextConfig;
