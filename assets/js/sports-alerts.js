(() => {
  const U=window.VBUtil, user=U?.session.get(), button=document.getElementById("sportsAlerts");
  const installed=navigator.standalone||matchMedia("(display-mode: standalone)").matches;
  const key="winb.sports.alerts.v2:"+(user?.phone||"guest");
  const api=(path,body)=>U.paymentApi("/api/support/push-"+path,{body,timeout:20000});
  const supported=navigator.serviceWorker&&window.Notification&&window.PushManager;
  const remember=(storage,value)=>{try{window[storage].setItem(key,value);}catch{}};
  let card;
  async function show(){
    if(card?.isConnected)return;
    const panel=card=document.createElement("aside");
    panel.style.cssText="position:fixed;bottom:calc(82px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);width:min(92vw,390px);max-height:76dvh;overflow:auto;box-sizing:border-box;background:#20222b;color:white;border:1px solid #474957;border-radius:14px;padding:16px;box-shadow:0 8px 32px #0008;z-index:10000;font:15px/1.45 system-ui";
    panel.innerHTML=`<img src="/assets/img/app/w-icon-192.png" width="44" height="44" alt="" style="float:left;border-radius:10px;margin-right:12px">
      <strong>WINBCASINO alerts</strong><div role="status">Checking this device…</div>
      <label style="display:flex;align-items:flex-start;clear:both;gap:10px;padding:14px 0;font-size:14px">
        <input type="checkbox" style="width:20px;height:20px;flex:none;accent-color:#ffca54">
        Send me upcoming match and game promotions. 18+ only. Up to one per day, 9 am–9 pm Ghana time.
      </label>
      <div style="display:flex;gap:12px;clear:both"><button disabled style="flex:1;background:#ffca54;color:#181920;font-weight:bold;border-radius:7px;padding:12px 6px">Connect alerts</button><button style="color:white;padding:8px">Later</button></div>
      <button style="margin-top:10px;color:#ffda7c;font-size:13px;text-decoration:underline">Turn off promotions on all devices</button>`;
    document.body.append(panel);
    const [save,close,off]=panel.querySelectorAll("button"),promo=panel.querySelector("input"),note=panel.querySelector("[role=status]");
    const message=text=>{note.textContent=text;};
    close.onclick=()=>{remember("sessionStorage","later");panel.remove();};
    if(!user){
      message("Sign in to manage your alerts.");
      panel.querySelector("label").remove();save.remove();off.remove();return;
    }
    off.onclick=async()=>{
      off.disabled=true;
      const r=await api("preferences",{disable:true});
      if(r.ok){promo.checked=false;message("Promotions are off on all devices.");}
      else message("Could not update preferences. Check your connection.");
      off.disabled=false;
    };
    if(!supported||Notification.permission==="denied"){
      message(!supported?"Open the installed app on a device that supports notifications.":"Allow notifications in your device settings, then reopen Alerts.");
      save.remove();panel.querySelector("label").remove();return;
    }
    try{
      await navigator.serviceWorker.register("/sw.js");
      const reg=await navigator.serviceWorker.ready;
      let sub=await reg.pushManager.getSubscription();
      const [config,prefs]=await Promise.all([api("key"),api("preferences",{endpoint:sub?.endpoint})]);
      if(!config.ok||!prefs.ok){message("Unable to load alerts. Check your connection and sign in again.");return;}
      if(!config.data.key){message("The notification server is unavailable. Please try again later.");return;}
      const bytes=Uint8Array.from(atob(config.data.key.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
      promo.checked=prefs.data.promotions;
      message(prefs.data.connected?"Match alerts are connected.":"Get updates for your bets on this device.");
      save.disabled=false;
      if(prefs.data.connected)save.textContent="Save and test";
      save.onclick=async()=>{
        save.disabled=off.disabled=promo.disabled=true;
        try{
          if(Notification.permission!=="granted"&&await Notification.requestPermission()!=="granted"){
            message("Notifications are off in device settings.");return;
          }
          message("Connecting to the notification service…");
          const old=sub?.options?.applicationServerKey;
          if(old&&new Uint8Array(old).some((b,i)=>bytes[i]!==b)){await sub.unsubscribe();sub=null;}
          if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
          if(U.session.get()?.token!==user.token){message("Please reopen Alerts after signing in.");return;}
          const r=await api("subscribe",{...sub.toJSON(),sports:true,promotions:promo.checked});
          if(!r.ok||!r.data.ok){
            message(r.status===401?"Please sign in again.":"Push confirmation failed. Reopen Alerts to retry.");
            sub=await reg.pushManager.getSubscription();return;
          }
          remember("localStorage","connected");
          message(promo.checked?"Connected. Daily reminders are on.":"Connected. Promotions are off for this device.");
          close.textContent="Done";save.textContent="Save and test";
        }catch{message("Could not connect. Check device notification permissions and try again.");}
        finally{save.disabled=off.disabled=promo.disabled=false;}
      };
    }catch{message("The device notification service is unavailable. Reopen Alerts to retry.");}
  }
  if(button)button.onclick=show;
  try{
    if(user&&installed&&supported&&Notification.permission!=="denied"&&!localStorage.getItem(key)&&!sessionStorage.getItem(key))void show();
  }catch{}
})();
