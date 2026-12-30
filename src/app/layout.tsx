import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Shell } from "@/components/shell";
import "./globals.css";

export const metadata: Metadata = {
  title: "Satzweise Schwedisch",
  description: "Schwedisch lernen in ganzen Sätzen",
  appleWebApp: { capable: true, title: "Satzweise", statusBarStyle: "default" },
  icons: { icon: "/icon-192.png", apple: "/icon-192.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

/** Läuft vor dem ersten Zeichnen, damit das Dunkel-Design nicht aufblitzt. */
const theme = `(function(){try{var t=localStorage.getItem("satzweise-theme")}catch(e){}var m=matchMedia("(prefers-color-scheme: dark)");function s(){var v;try{v=localStorage.getItem("satzweise-theme")}catch(e){}document.documentElement.dataset.theme=v==="dark"||v==="light"?v:m.matches?"dark":"light"}s();m.addEventListener("change",s);addEventListener("satzweise-theme",s)})()`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="de-CH" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: theme }} /></head>
      <body><Shell>{children}</Shell></body>
    </html>
  );
}
