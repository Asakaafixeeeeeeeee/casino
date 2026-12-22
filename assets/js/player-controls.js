(() => {
  const U=window.VBUtil;
  if(!U||window.playerControlsLoaded)return;
  window.playerControlsLoaded=true;
  const pages={
    me:["Me","/me.html"],deposit:["Deposit","/wallet.html"],casino:["Casino","/games.html"],
    history:["Bet history","/sports.html#history"],sports:["Sports","/sports.html"],support:["Support","/support.html?chat=1"]
  };
  function historyPage(){
    if(location.pathname.endsWith("/sports.html")&&location.hash==="#history"){
      document.querySelector('[data-view="history"]')?.click();
    }
  }
  if(document.readyState==="loading")window.addEventListener("DOMContentLoaded",historyPage,{once:true});
  else historyPage();
  const targets={
    withdraw:"#wdSubmit,#wdInstant",
    deposit:"#depSubmit",
    stake:"#place,#quickPlace,#mnGo[data-state=bet],#glGo[data-state=bet],#cxGo[data-state=bet],#goBtn[data-state=bet],#bnGo,#ltBuy,#ltConfirmBuy,#rlSpin,#olSpin,#olBuy,#olBuyYes,#frSpin,#wgPlay,#mbGo,.fc-pick,.mg-act,#eoRebet,#sbRebet,[data-cta]:not(.cash):not(.cancel):not(.ko-wait)"
  };
  let locks={},session="",busy=false,popup=null;
  const markers=new Map();
  const style=document.createElement("style");
  style.textContent=`
    [data-admin-lock]{opacity:.48!important;cursor:not-allowed!important}
    .action-lock-reason{display:block;grid-column:1/-1;flex-basis:100%;font:500 13px/1.5 system-ui;color:#ffdb92;background:#302515;border:1px solid #775c29;border-radius:8px;margin:6px 0;padding:9px 12px;white-space:pre-wrap;overflow-wrap:anywhere;text-align:left;box-sizing:border-box}
    #playerNotice{background:#191a20;color:#fff;border:1px solid #43444a;border-radius:19px;padding:22px;width:min(90vw,410px);max-height:80dvh;margin:auto;box-sizing:border-box;font:15px/1.55 system-ui}
    #playerNotice::backdrop{background:#000b}
    #playerNotice strong{color:#ffcb43;letter-spacing:1px}
    #playerNotice p{white-space:pre-wrap;overflow-wrap:anywhere;margin:15px 0 22px}
    #playerNotice div{display:flex;gap:10px}
    #playerNotice :is(button,a){flex:1;text-align:center;padding:12px 5px;background:#31323a;border-radius:9px;font:600 15px system-ui;color:white}
    #playerNotice a,#playerNotice button:only-child{background:#ffca43;color:#131416}
  `;
  document.head.append(style);
  function paint(){
    const current=new Map();
    for(const [action,selector] of Object.entries(targets)){
      if(!locks[action])continue;
      document.querySelectorAll(selector).forEach(b=>{
        if(b.hidden||b.closest("[hidden]")||/cash out|cashout|cancel|stop auto/i.test(b.textContent))return;
        current.set(b,action);
      });
    }
    for(const [b,note] of markers){
      if(!current.has(b)){
        delete b.dataset.adminLock;
        b.removeAttribute("aria-disabled");
        note.remove();markers.delete(b);
      }
    }
    for(const [b,action] of current){
      const note=markers.get(b)||document.createElement("small");
      if(!markers.has(b)){
        note.className="action-lock-reason";
        note.setAttribute("role","status");
        b.dataset.adminLock=action;
        b.setAttribute("aria-disabled","true");
        markers.set(b,note);
      }
      if(!note.isConnected){
        const anchor=b.closest(".betActions")||b;
        anchor.after(note);
      }
      if(note.textContent!==locks[action])note.textContent=locks[action];
    }
  }
  function block(e){
    const b=e.target.closest?.("[data-admin-lock]");
    if(!b)return;
    e.preventDefault();e.stopImmediatePropagation();
    markers.get(b)?.scrollIntoView({block:"nearest"});
  }
  for(const type of ["pointerdown","mousedown","click","touchstart"])window.addEventListener(type,block,{capture:true,passive:false});
  function show(notice){
    const dialog=popup=document.createElement("dialog");
    dialog.id="playerNotice";
    dialog.setAttribute("aria-label","Message from WINBCASINO");
    dialog.innerHTML="<strong>WINBCASINO</strong><p></p><div><button type='button'>Close</button></div>";
    dialog.querySelector("p").textContent=notice.message;
    const link=pages[notice.destination];
    if(link){
      const a=document.createElement("a");a.href=link[1];a.textContent="Open "+link[0];
      dialog.querySelector("div").append(a);
    }
    dialog.querySelector("button").onclick=()=>dialog.close();
    dialog.onclose=()=>{dialog.remove();popup=null;};
    document.body.append(dialog);
    dialog.showModal();
  }
  async function update(){
    if(busy||document.hidden)return;
    const token=U.session.get()?.token||"";
    if(session!==token){session=token;locks={};paint();popup?.close();}
    if(!token)return;
    busy=true;
    try{
      const r=await U.paymentApi("/api/user/controls");
      if(!r.ok||U.session.get()?.token!==token)return;
      locks=r.data.locks||{};
      paint();
      const id=r.data.pending;
      if(!id||popup||document.hidden||document.querySelector("dialog[open],.me-sheet.show"))return;
      const result=await U.paymentApi("/api/user/controls/claim",{body:{id,idempotency_key:"notice:"+id}});
      if(result.ok&&result.data.notice&&U.session.get()?.token===token)show(result.data.notice);
    }finally{busy=false;}
  }
  window.addEventListener("pageshow",update);
  document.addEventListener("visibilitychange",update);
  setInterval(()=>{if(Object.keys(locks).length||markers.size)paint();},450);
  setInterval(update,20000);
  void update();
})();
