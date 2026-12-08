
import type { NextConfig } from "next";

// The FastAPI backend (Render private network address in production).
const RAW_API_ORIGIN = process.env.REVV_API_ORIGIN || "http://127.0.0.1:8000";
const API_ORIGIN = RAW_API_ORIGIN.includes("://") ? RAW_API_ORIGIN : `http://${RAW_API_ORIGIN}`;
const NO_INDEX = Boolean(process.env.REVV_BETA_CODE) || process.env.REVV_NOINDEX === "1";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        // Compatible with Next.js hydration and the local Three.js renderer.
        // A strict script CSP still needs per-response nonces.
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
        ...(process.env.REVV_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
        ...(NO_INDEX ? [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] : []),
      ],
    }];
  },
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
    // Optional, dev only: comma-separated LAN hosts (e.g. 192.168.1.20) to test on a phone.
    ...(process.env.REVV_DEV_HOSTS || "").split(",").map((host) => host.trim()).filter(Boolean),
  ],

  turbopack: {
    root: process.cwd(),
  },

  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${API_ORIGIN}/api/v1/:path*`,
      },
      {
        source: "/uploads/:path*",
        destination: `${API_ORIGIN}/uploads/:path*`,
      },
    ];
  },
};

export default nextConfig;
