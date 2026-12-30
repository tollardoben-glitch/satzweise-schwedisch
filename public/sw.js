/* Offline-Hülle. Bei Änderungen an der Strategie VERSION erhöhen. */
const VERSION = "v1";
const SHELL = `huelle-${VERSION}`, ASSETS = `dateien-${VERSION}`;
const PAGES = ["/", "/session", "/lesen", "/gespraech", "/fehler", "/fortschritt", "/einstufung", "/einstellungen"];

/** Seiten holen und alle darin erwähnten Build-Dateien mitspeichern, damit auch nie besuchte Seiten offline laufen. */
async function precache() {
  const shell = await caches.open(SHELL), assets = await caches.open(ASSETS);
  const files = new Set(["/manifest.webmanifest", "/icon-192.png", "/icon-512.png"]);
  await Promise.all(PAGES.map(async (path) => {
    const res = await fetch(path, { cache: "reload" });
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    const html = await res.clone().text();
    for (const m of html.matchAll(/\/_next\/static\/[^"'\\\s)<>]+/g)) files.add(m[0]);
    await shell.put(path, res);
  }));
  await Promise.all([...files].map(async (f) => {
    if (await assets.match(f)) return;
    const res = await fetch(f);
    if (!res.ok) return;
    if (f.includes(".css")) {
      for (const m of (await res.clone().text()).matchAll(/url\(["']?([^"')]+\.woff2)/g)) {
        const url = new URL(m[1], new URL(f, location.origin)).href;
        const font = await fetch(url);
        if (font.ok) await assets.put(url, font);
      }
    }
    await assets.put(f, res);
  }));
}
self.addEventListener("install", (e) => e.waitUntil(precache().then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key !== SHELL && key !== ASSETS) await caches.delete(key);
  await self.clients.claim();
})()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    e.respondWith((async () => {
      const shell = await caches.open(SHELL);
      try {
        const res = await fetch(e.request, { signal: AbortSignal.timeout(4000) });
        if (res.ok && PAGES.includes(url.pathname)) await shell.put(url.pathname, res.clone());
        return res;
      } catch {
        return (await shell.match(url.pathname)) ?? (await shell.match("/")) ?? Response.error();
      }
    })());
  } else if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/content/") || /\.(png|svg|woff2|webmanifest)$/.test(url.pathname)) {
    e.respondWith((async () => {
      const assets = await caches.open(ASSETS);
      const hit = await assets.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) await assets.put(e.request, res.clone());
      return res;
    })());
  }
});
