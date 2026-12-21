(async () => {
  if (!navigator.standalone && !matchMedia("(display-mode: standalone)").matches) return;
  if (!navigator.serviceWorker || !window.Notification || Notification.permission === "denied") return;
  const U = window.VBUtil;
  const key = "winb.sports.alerts.v1";
  const saved = () => { try { return localStorage.getItem(key); } catch { return null; } };
  const remember = value => { try { localStorage.setItem(key, value); } catch {} };
  const user = U?.session.get();
  const confirmed = Notification.permission === "granted" && !!saved();
  if (confirmed && (!user || saved() === "connected")) return;
  try { if (sessionStorage.getItem(key)) return; } catch {}

  const card = document.createElement("aside");
  card.style.cssText = "position:fixed;bottom:calc(82px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);width:min(92vw,390px);box-sizing:border-box;background:#20222b;color:white;border:1px solid #474957;border-radius:14px;padding:15px;box-shadow:0 8px 32px #0008;z-index:10000;font:15px/1.4 system-ui";
  card.innerHTML = '<img src="/assets/img/app/w-icon-192.png?v=holiday" width="44" height="44" alt="" style="float:left;border-radius:10px;margin-right:12px"><strong>Sports feed</strong><div role="status">Get match updates on this device.</div><div style="display:flex;clear:both;gap:10px;padding-top:14px"><button style="flex:1;background:#ffca54;color:#181920;font-weight:bold;border-radius:7px;padding:12px 6px">Allow notifications</button><button style="color:white;background:transparent;padding:8px">Later</button></div>';
  const [allow, later] = card.querySelectorAll("button");
  const note = card.querySelector("[role=status]");
  if (confirmed) allow.textContent = "Connect match alerts";
  later.onclick = () => {
    try { sessionStorage.setItem(key, "later"); } catch {}
    card.remove();
  };
  document.body.append(card);
  let tested = confirmed;
  allow.onclick = async () => {
    allow.disabled = true;
    try {
      if (Notification.permission !== "granted" && await Notification.requestPermission() !== "granted") {
        note.textContent = "Notifications are off. You can allow them in device settings.";
        allow.hidden = true;
        later.textContent = "Close";
        return;
      }
      const sw = navigator.serviceWorker;
      await sw.register("/sw.js");
      const reg = await sw.ready;
      if (!tested) {
        await reg.showNotification("WIN B Sports", {
          body: "Notifications are allowed for your sports feed.",
          icon: "/assets/img/app/w-icon-192.png?v=holiday",
          tag: "sports-confirmation", data: { url: "/sports.html" }
        });
        tested = true;
        remember("tested");
      }
      if (user && reg.pushManager) {
        let sub = await reg.pushManager.getSubscription();
        if (!sub) {
          const result = await U.paymentApi("/api/support/push-key");
          if (!result.ok || !result.data?.key) throw Error();
          const base64 = result.data.key.replace(/-/g, "+").replace(/_/g, "/");
          const applicationServerKey = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
          sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
        }
        const result = await U.paymentApi("/api/support/push-subscribe", { body: sub.toJSON() });
        if (!result.ok || !result.data?.ok) throw Error();
        remember("connected");
      }
      card.remove();
    } catch {
      note.textContent = tested ? "Test sent. Match alerts could not connect." : "Could not send the test notification.";
      allow.textContent = "Try again";
      allow.disabled = false;
    }
  };
})();
