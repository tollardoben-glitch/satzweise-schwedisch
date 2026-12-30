import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Alle Seiten sind statische Hüllen, die Daten liegen im Browser. Das macht sie offline cachebar.
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },
  async headers() {
    return [
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      { source: "/:path*", headers: [{ key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
};
export default nextConfig;
