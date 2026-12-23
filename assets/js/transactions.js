/* Transaction records: deposits and withdrawals from the server, filtered by type and status, grouped by day */
(function () {
  "use strict";
  const U = window.VBUtil;
  const $ = (id) => document.getElementById(id);
  const list = $("txrList");
  const filter = { kind: "all", status: "all" };
  let all = [], hidden = false, busy = false;
  const toggle = $("txrHidden");

  const STATUS = { success: ["ok", "Success"], pending: ["wait", "Pending"], failed: ["bad", "Failed"] };

  function maskId(phone) {
    const p = U.normalizePhone(phone || "");
    return /^0\d{9}$/.test(p) ? p.slice(0, 2) + "*****" + p.slice(7) : "";
  }

  function dayLabel(d) {
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return "Today";
    if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
    return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  }

  function row(t) {
    const d = new Date(t.created_at);
    const dep = t.kind === "deposit";
    const [tone, label] = STATUS[t.status] || STATUS.pending;
    const ref = dep ? t.ref : t.ref.slice(0, 8).toUpperCase();
    const to = t.destination ? maskId(t.destination) : "";
    const detail = !dep ?
      (t.status === "success" ? "Paid to " + to :
       t.status === "failed" ? "Returned to your balance" + (t.reason ? " · " + t.reason : "") :
       "To " + to + " · awaiting payout") :
      t.status === "failed" && t.reason ? t.reason :
      t.status === "pending" ? "Waiting for confirmation" : "";
    return '<div class="txr-row">' +
      '<span class="txr-ico ' + (dep ? "in" : "out") + '">' + U.icon(dep ? "plus" : "withdraw") + "</span>" +
      '<span class="txr-main"><strong>' + (dep ? "Deposit" : "Withdrawal") + "</strong>" +
      "<small>" + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + " · Ref " + U.esc(ref) + "</small>" +
      (detail ? '<small class="txr-detail ' + (t.status === "failed" ? "bad" : "") + '">' + U.esc(detail) + "</small>" : "") +
      "</span>" +
      '<span class="txr-end"><b class="' + (dep ? "in" : "out") + '">' + (dep ? "+ " : "− ") + U.money(t.amount) + "</b>" +
      '<span class="tx-badge ' + tone + '">' + label + "</span>" +
      (!dep && ["success","failed"].includes(t.status) ? '<button type="button" style="padding:9px 4px;color:var(--gold,#ffca40);background:transparent;border:0" data-visibility="'+U.esc(t.ref)+'">'+(hidden?"Restore":"Delete")+'</button>' : "") +
      "</span></div>";
  }

  function render() {
    const shown = all.filter((t) =>
      (filter.kind === "all" || t.kind === filter.kind) && (filter.status === "all" || t.status === filter.status));
    $("txrCount").textContent = all.length ? shown.length + (shown.length === 1 ? " record" : " records") : "";
    if (!shown.length) {
      list.innerHTML = '<div class="me-empty"><span class="me-done-ico">' + U.icon("receipt") + "</span>" +
        "<p>" + (hidden && !all.length ? "No hidden withdrawals." : all.length ? "No records match these filters." : "No transactions yet. Your deposits and withdrawals will appear here.") + "</p>" +
        (all.length ? "" : '<a class="btn btn-primary" href="wallet.html">Make a deposit</a>') + "</div>";
      return;
    }
    let html = "";
    let day = "";
    shown.forEach((t) => {
      const label = dayLabel(new Date(t.created_at));
      if (label !== day) {
        if (day) html += "</div>";
        html += '<h2 class="txr-day">' + label + '</h2><div class="txr-group">';
        day = label;
      }
      const swipe=!hidden&&t.kind==="withdrawal"&&["success","failed"].includes(t.status);
      html += swipe ? '<div class="txr-swipe"><span aria-hidden="true">Delete</span>'+row(t)+'</div>' : row(t);
    });
    list.innerHTML = html + "</div>";
  }

  document.querySelectorAll("[data-kind]").forEach((b) => b.addEventListener("click", () => {
    filter.kind = b.dataset.kind;
    document.querySelectorAll("[data-kind]").forEach((x) => {
      x.classList.toggle("on", x === b);
      x.setAttribute("aria-selected", String(x === b));
    });
    render();
  }));
  document.querySelectorAll("[data-status]").forEach((b) => b.addEventListener("click", () => {
    filter.status = b.dataset.status;
    document.querySelectorAll("[data-status]").forEach((x) => {
      x.classList.toggle("on", x === b);
      x.setAttribute("aria-pressed", String(x === b));
    });
    render();
  }));

  if (!U.session.get()) {
    $("msg").innerHTML = "<div class='alert alert-error'>Please <a href='register.html#login'>log in</a> to see your transactions.</div>";
    return;
  }

  async function load(){
    busy=true;
    toggle.disabled=true;
    $("msg").textContent="";
    list.innerHTML='<div class="txr-loading" aria-label="Loading"><i></i><i></i><i></i><i></i></div>';
    all=[];
    try{
      const r=await U.paymentApi("/api/user/transactions"+(hidden?"?hidden=1":""));
      if(!r.ok||!Array.isArray(r.data?.transactions))throw Error();
      all=r.data.transactions;
      render();
    }catch{
      list.innerHTML="";
      $("msg").textContent="Could not load transactions. Refresh to try again.";
    }finally{busy=false;toggle.disabled=false;}
  }
  toggle.onclick=()=>{
    if(busy)return;
    hidden=!hidden;
    toggle.textContent=hidden?"Back to transaction history":"Hidden withdrawals";
    toggle.setAttribute("aria-pressed",String(hidden));
    document.querySelector('[data-kind="all"]').click();
    document.querySelector('[data-status="all"]').click();
    document.querySelectorAll("[data-kind]").forEach(b=>b.disabled=hidden);
    load();
  };
  let drag;
  function resetDrag(){
    if(!drag)return;
    drag.row.style.transform="";
    drag.row.style.transition="";
    drag=null;
  }
  list.addEventListener("pointerdown",e=>{
    resetDrag();
    if(busy||hidden||!e.isPrimary||e.button!==0)return;
    const row=e.target.closest(".txr-swipe .txr-row");
    if(!row)return;
    drag={row,id:e.pointerId,x:e.clientX,y:e.clientY,limit:Math.min(110,row.clientWidth*.32)};
  });
  list.addEventListener("pointermove",e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const dx=drag.x-e.clientX,dy=Math.abs(e.clientY-drag.y);
    if(!drag.active){
      if(Math.max(Math.abs(dx),dy)<10)return;
      if(dx<dy*1.5||dx<=0)return resetDrag();
      drag.active=true;
      drag.row.setPointerCapture(e.pointerId);
      drag.row.style.transition="none";
    }
    drag.row.style.transform="translateX(-"+Math.max(0,Math.min(dx,drag.limit+36))+"px)";
  });
  list.addEventListener("pointerup",e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const {row,x,y,active,limit}=drag;
    resetDrag();
    if(!active)return;
    const dx=x-e.clientX;
    if(dx>=limit&&dx>Math.abs(y-e.clientY)*1.25&&row.isConnected&&!hidden)
      changeVisibility(row.querySelector("[data-visibility]"),true);
  });
  list.addEventListener("pointercancel",resetDrag);
  list.addEventListener("lostpointercapture",e=>{if(drag?.row===e.target)resetDrag();});
  list.addEventListener("click",event=>changeVisibility(event.target.closest("[data-visibility]"),false));
  async function changeVisibility(btn,swiped){
    if(!btn||busy)return;
    const ref=btn.dataset.visibility;
    if(!swiped&&!hidden&&!confirm("Remove withdrawal "+ref.slice(0,8).toUpperCase()+" from your history? You can restore it under Hidden withdrawals. Your balance and the official record stay unchanged."))return;
    busy=true;toggle.disabled=true;btn.disabled=true;
    try{
      const r=await U.paymentApi("/api/user/transactions/visibility",{body:{ref,hidden:!hidden,idempotency_key:crypto.randomUUID()}});
      if(!r.ok||!r.data?.ok)throw Error();
      all=all.filter(t=>t.kind!=="withdrawal"||t.ref!==ref);
      render();
      $("msg").textContent=hidden?"Withdrawal restored.":"Removed from history. See Hidden withdrawals to restore it.";
    }catch{$("msg").textContent="Could not update history. Refresh and try again.";}
    finally{busy=false;toggle.disabled=false;btn.disabled=false;}
  }
  load();
})();
