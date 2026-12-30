import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Satzweise Schwedisch", short_name: "Satzweise", description: "Schwedisch lernen in ganzen Sätzen", lang: "de-CH",
    start_url: "/", display: "standalone", background_color: "#f4f6f9", theme_color: "#f4f6f9",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
