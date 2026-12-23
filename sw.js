/* WINBCASINO service worker: shows support-reply push notifications and opens the chat when one is tapped. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async()=>{
  // Replace pre-remix Sports HTML without disturbing active tabs or saved betslips.
  const cache = await caches.open(shellCache);
  await cache.delete("/sports.html");
  await self.clients.claim();
})().catch(()=>self.clients.claim())));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { /* plain text */ }
  const title = data.title || "WINBCASINO";
  const options = {
    body: data.body || "You have received a new message from WINBCASINO Support. Tap to view your conversation.",
    icon: "/assets/img/app/w-icon-192.png",
    badge: "/assets/img/winb-mark.svg",
    tag: data.tag || "support-reply",
    renotify: true,
    data: { url: data.url || "/support.html?chat=1" },
  };
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const visible = wins.filter((c) => c.visibilityState === "visible");
    const support = !data.tag || data.tag === "support-reply";
    if (visible.length && support) {
      /* they're on the site: the page shows its own in-site notification */
      visible.forEach((c) => c.postMessage({ type: "support-reply" }));
      return;
    }
    await self.registration.showNotification(title, options);
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/support.html?chat=1";
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of wins) {
      if ("focus" in c) {
        await c.focus();
        if ("navigate" in c) await c.navigate(url).catch(() => undefined);
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});

// Only static public page shells and their versioned scripts/styles. Never cache API calls.
const shellCache = "winb-shell-v1";
const pages = /^\/(?:index|me|sports|games|promotions|wallet|withdraw|transactions|support|scores)\.html$/;
const asset = /^\/assets\/(?:js|css)\/[\w.-]+\.(?:js|css)$/;
const pending = new Map();
function refresh(key) {
  if (!pending.has(key)) pending.set(key, (async () => {
    const response = await fetch(key, {credentials:"omit",cache:"no-cache"});
    if (response.status === 200 && !response.redirected &&
        !/private|no-store/i.test(response.headers.get("cache-control") || "") &&
        /^(text\/html|text\/css|(?:text|application)\/javascript)\b/i.test(response.headers.get("content-type") || "")) {
      const copy = response.clone();
      await caches.open(shellCache).then(c => c.put(key,copy)).catch(()=>{});
    }
    return response;
  })().finally(()=>pending.delete(key)));
  return pending.get(key).then(r=>r.clone());
}
async function cached(key) {
  const r = await caches.match(key,{cacheName:shellCache}).catch(()=>null);
  return r && Date.now()-Date.parse(r.headers.get("date")) < 3600000 ? r : null;
}
self.addEventListener("fetch", e=>{
  const u = new URL(e.request.url);
  if (u.origin!==self.location.origin || e.request.method!=="GET" || e.request.cache==="reload" || e.request.cache==="no-store") return;
  const page = e.request.mode==="navigate" && (pages.test(u.pathname)||u.pathname==="/");
  if (!page && !(asset.test(u.pathname)&&/^\?v=[\w.-]+$/.test(u.search)&&["script","style"].includes(e.request.destination))) return;
  const key = page ? (u.pathname==="/" ? "/index.html" : u.pathname) : u.pathname+u.search;
  const hit = cached(key);
  e.respondWith(hit.then(r=>r||refresh(key)));
  e.waitUntil(hit.then(r=>r && Date.now()-Date.parse(r.headers.get("date")) > 60000 && refresh(key)).catch(()=>{}));
});
self.addEventListener("message", e=>{
  if(e.data!=="warm-navigation") return;
  e.waitUntil((async()=>{
    const keys = ["/me.html","/index.html","/promotions.html","/wallet.html","/sports.html"];
    const shells = keys.map(async key => (await cached(key)) || refresh(key).catch(()=>null));
    for(const shell of shells){
      const page = await shell;
      if(!page?.ok) continue;
      const urls = [...new Set((await page.text()).match(/assets\/(?:js|css)\/[\w.-]+\.(?:css|js)\?v=[\w.-]+/g)||[])];
      await Promise.allSettled(urls.map(async path=>await cached("/"+path)||refresh("/"+path)));
    }
  })().catch(()=>{}));
});
