/** @type {import('next').NextConfig} */
const withSerwist = require("@serwist/next").default({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  register: true,
  // In dev, chunk URLs carry no content hash, and the SW's CacheFirst rule
  // for /_next/static would serve stale code. Test the SW with a build.
  disable: process.env.NODE_ENV === "development",
  // The default reloads the page when the connection returns, which aborts a
  // running week generation and closes the Recap.
  reloadOnOnline: false,
  // Don't set additionalPrecacheEntries: it replaces the public/ file list.
});

const nextConfig = withSerwist({
  reactStrictMode: true,
  // iOS specific: Enable output for better PWA support
  output: "standalone",
  // Fix cross-origin request warning for development
  // The LAN IP lets a phone on the same Wi-Fi load the dev server; without it
  // the JS is blocked and the app never gets past the splash screen.
  allowedDevOrigins: [
    "nf4qfd-3000.csb.app",
    "localhost:3000",
    "192.168.178.23",
  ],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "api.dicebear.com" },
    ],
    // iOS specific: Enable image optimization for PWA
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
  },
  // Long-lived caching is only safe for content-hashed files, i.e. production
  // /_next/static. Dev chunks and HTML share URLs across builds — caching them
  // as immutable makes browsers serve stale code forever.
  async headers() {
    if (process.env.NODE_ENV !== "production") {
      return [];
    }
    return [
      {
        source: "/_next/static/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
  // iOS specific: Redirects for PWA
  async redirects() {
    return [
      // Ensure clean URLs for PWA
      {
        source: "/index.html",
        destination: "/",
        permanent: true,
      },
    ];
  },
});

module.exports = nextConfig;
