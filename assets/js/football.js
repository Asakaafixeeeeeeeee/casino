(() => {
  "use strict";
  const U = window.VBUtil, $ = id => document.getElementById(id);
  const esc = x => U.esc(String(x ?? ""));
  const ghs = x => "GHS " + Number(x).toLocaleString("en-GH",{minimumFractionDigits:2,maximumFractionDigits:2});
  const api = (path, body) => U.paymentApi("/api/football"+path,{body,timeout:15000});
  let data = {fixtures:[]}, view = "all", league = "", market = "1X2", expanded = "";
  let picks = [], tickets = {open:[],history:[],wins:[]}, busy = false, sending = false;
  if(U.session.get()){
    $("account").innerHTML='GHS <span data-wallet-balance-num></span>';
    U.wallet.paint();
  }
  $("findTeam").onclick=()=>{
    $("filters").classList.add("searching");
    $("search").focus();
    $("filters").scrollIntoView();
  };
  let competition="";
  const live = f => ["LIVE","HALF_TIME"].includes(f.status);
  function clock(f) {
    if(f.status==="SCHEDULED") return new Date(f.starts_at).toLocaleString("en-GB",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"Africa/Accra"});
    if(f.status!=="LIVE") return f.status.replace("_"," ");
    const s = Number(f.seconds || 0);
    return "LIVE "+(s>=5460?"90+"+Math.floor(s/60-90):String(Math.floor(s/60)).padStart(2,"0"))+":"+String(s%60).padStart(2,"0");
  }
  const photo = src => /^(https:\/\/|data:image\/(png|jpeg|webp);base64,|\/api\/football\/)/.test(src)
    ? `<img loading="lazy" alt="" src="${esc(src.startsWith("/")?U.paymentBase+src:src)}">` : "";
  function odds(f,key) {
    return `<div class="prices">${(f.markets||[]).filter(m=>m.key===key).map(m=>
      `<button data-pick="${esc(m.id)}" class="odd ${picks.some(p=>p.id===m.id)?"selected":""}" ${m.locked||!data.wagering_enabled?"disabled":""}><span>${esc(m.name)}</span>${m.locked?"—":Number(m.odds).toFixed(2)}</button>`
    ).join("")||'<span>—</span>'}</div>`;
  }
  function game(f) {
    const keys = [...new Set((f.markets||[]).map(m=>m.key))];
    const key = keys.includes(market)?market:keys[0];
    return `<article class="game"><small class="${live(f)?"live":""}">${esc(clock(f))} ${f.source==="custom"?" · Custom":""}
      <button data-expand="${esc(f.id)}">${expanded===f.id?"Close":"+"+keys.length+" Markets"}</button></small>
      <div class="teams">${["home","away"].map(side=>`<div>${photo(f[side+"_team_logo"])}${esc(f[side+"_team"])}<b>${esc(f[side+"_score"])}</b></div>`).join("")}</div>
      <div>${key&&key!==market?`<small>${esc(key)}</small>`:""}${odds(f,key)}</div>
      ${expanded===f.id?`<div class="more">${keys.map(k=>`<div class="marketTitle">${esc(k)}</div>${odds(f,k)}`).join("")||"No open markets"}</div>`:""}</article>`;
  }
  function render(){
    const rows = data.fixtures, mine = ["open","history"].includes(view);
    document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("on",b.dataset.view===view));
    $("filterName").hidden=!competition;
    $("filterName").textContent=competition+"  "+(competition==="England"?"Premier League":"La Liga")+"  \u00d7";
    $("liveCount").textContent=rows.filter(live).length;
    $("soonCount").textContent=rows.filter(f=>f.status==="SCHEDULED").length;
    $("markets").style.display = mine?"none":"flex";
    const list = ["",...new Set(rows.map(f=>f.league).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    $("leagues").innerHTML=list.map(l=>`<button data-league="${esc(l)}" class="${league===l?"on":""}">${esc(l||"All competitions")}</button>`).join("");
    if(mine) return renderTickets();
    const tabs = [...new Set(["1X2","Double Chance","Over/Under 2.5","BTTS",...rows.flatMap(f=>(f.markets||[]).map(m=>m.key))])];
    $("markets").innerHTML=tabs.map(k=>`<button data-market="${esc(k)}" class="${market===k?"on":""}">${esc(k)}</button>`).join("");
    const groups = new Map();
    for(const f of rows){
      if(competition && !(competition==="England" ? /premier league/i.test(f.league) && (!f.country || /england/i.test(f.country)) : /la liga|laliga/i.test(f.league))) continue;
      if(league && f.league!==league || ![f.home_team,f.away_team,f.league,f.country].join(" ").toLowerCase().includes($("search").value.toLowerCase())) continue;
      const pending=f.status==="SCHEDULED";
      const until=Date.parse(f.starts_at)-Date.now();
      if(view==="hours" && !(pending && until>=0 && until<=10800000)) continue;
      if(view==="live"&&!live(f)||view==="pending"&&!pending||view==="results"&&(pending||live(f))||view==="all"&&!pending&&!live(f)||view==="today"&&f.starts_at.slice(0,10)!==new Date().toISOString().slice(0,10)) continue;
      const name = [f.country,f.league].filter(Boolean).join(" · ");
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name).push(f);
    }
    $("matches").innerHTML=[...groups].map(([name,fs])=>`<div class="comp">${photo(fs[0].logo)}${esc(name)}</div>${fs.map(game).join("")}`).join("")||
      `<div class="empty">${data.enabled===false?"Football is currently unavailable.":"No matches in this view."}</div>`;
  }
  const sidebar=$("leagues").parentElement;
  function toggleMenu(open){
    sidebar.classList.toggle("azOpen",open);
    $("az").classList.toggle("on",open);
    $("az").setAttribute("aria-expanded",String(open));
  }
  $("az").onclick=()=>{
    toggleMenu(!sidebar.classList.contains("azOpen"));
    sidebar.scrollIntoView({block:"start"});
  };
  $("search").oninput=render;
  $("showSlip").onclick=()=>$("slip").classList.add("visible");
  $("inlineSlip").onclick=()=>{ $("showSlip").click(); $("slip").scrollIntoView({block:"nearest"}); };
  $("closeSlip").onclick=()=>$("slip").classList.remove("visible");
  document.addEventListener("click",e=>{
    const b=e.target.closest("button");
    if(!b)return;
    const d=b.dataset;
    if(d.view || d.competition || d.league!==undefined){
      toggleMenu(false);
      competition=d.competition||"";
      if(!b.closest("#views") && d.league===undefined){
        league="";
        $("search").value="";
        $("filters").classList.remove("searching");
        $("board").scrollIntoView();
      }
    }
    if(d.competition){
      view="all";
      league="";
    } else if(d.view){view=d.view;$("closeSlip").click();}
    else if(d.league!==undefined){league=d.league;if(["open","history"].includes(view))view="all";}
    else if(d.market)market=d.market;
    else if(d.expand)expanded=expanded===d.expand?"":d.expand;
    else if(d.pick&&!sending){
      const f=data.fixtures.find(f=>f.markets?.some(m=>m.id===d.pick));
      if(!f)return;
      const m=f.markets.find(m=>m.id===d.pick), selected=picks.some(p=>p.id===m.id);
      picks=picks.filter(p=>p.fixture!==f.id);
      if(!selected)picks.push({...m,fixture:f.id,match:f.home_team+" v "+f.away_team});
      resetKey(); slip();
    } else if(d.remove&&!sending){picks=picks.filter(p=>p.id!==d.remove);resetKey();slip();}
    else return;
    render();
  });
  let key;
  function resetKey(){key=crypto.randomUUID();$("notice").textContent="";}
  function slip(){
    document.querySelectorAll(".count").forEach(b=>b.textContent=picks.length);
    $("showSlip").hidden=!picks.length;
    $("checkout").hidden=!picks.length;
    $("picks").innerHTML=picks.length?`<div class="comp">${picks.length===1?"Single":"Multiple"}</div>`+picks.map(p=>
      `<div class="ticket"><button data-remove="${esc(p.id)}" aria-label="Remove">×</button><b>${esc(p.name)} @ ${Number(p.odds).toFixed(2)}</b><br>${esc(p.key)} · ${esc(p.match)}</div>`).join(""):'<div class="empty">Your betslip is empty.<br>Select odds to add a bet.</div>';
    const total=picks.reduce((a,p)=>a*Number(p.odds),1);
    $("return").innerHTML=`Total odds <b>${total.toFixed(2)}</b><br>Potential return <b>${ghs(total*Number($("stake").value))}</b>`;
    const changed=picks.some(p=>!data.fixtures.some(f=>f.markets?.some(m=>m.id===p.id&&!m.locked&&Number(m.odds)===Number(p.odds))));
    $("place").disabled=sending||changed||!data.wagering_enabled||!$("stake").value||!$("stake").validity.valid;
    $("place").textContent=changed?"Prices changed · reselect":sending?"Placing…":"Place Bet";
  }
  $("stake").oninput=()=>{resetKey();slip();};
  $("place").onclick=async()=>{
    if(sending)return;
    if(!U.session.get())return $("notice").textContent="Sign in to place your bet.";
    sending=true;$("stake").disabled=true;slip();
    const r=await api("/bets",{key,stake:Number($("stake").value),picks:picks.map(p=>({id:p.id,odds:Number(p.odds)}))});
    sending=false;$("stake").disabled=false;
    if(r.ok){
      picks=[];resetKey();$("stake").value="";view="open";$("closeSlip").click();U.refreshBalance();
    }
    $("notice").textContent=r.ok?"Bet accepted":r.data.message||"Check Open Bets before retrying.";
    slip();await refresh();
  };
  function ticket(s){
    return `<article class="ticket"><strong>${esc(s.status)} · ${s.legs.length===1?"Single":"Multiple"}</strong> · ${esc(new Date(s.created_at).toLocaleString("en-GB"))}
      ${s.legs.map(l=>`<div>${esc(l.match)} <b>${esc(l.home_score)} – ${esc(l.away_score)}</b> ${esc(clock(l))}<br>${esc(l.key)} · ${esc(l.name)} @ ${Number(l.odds).toFixed(2)}</div>`).join("")}
      Stake ${ghs(s.stake)} · ${s.status==="OPEN"?"Potential return "+ghs(s.potential):"Paid "+ghs(s.payout)}</article>`;
  }
  function renderTickets(){
    $("matches").innerHTML=`<h2>${view==="open"?"Open Bets":"Bet History"}</h2>`+
      (tickets[view].map(ticket).join("")||`<div class="empty">${U.session.get()?"No bets here yet.":"Sign in to view bets."}</div>`);
  }
  const cup=$("cup");
  cup.oncancel=e=>e.preventDefault();
  function celebrate(){
    const win=tickets.wins[0];
    if(!win||cup.open)return;
    $("win").innerHTML=`<strong>${ghs(win.payout)}</strong>${ticket(win)}`;
    cup.showModal();
    window.dispatchEvent(new CustomEvent("football:win",{detail:{id:win.id}}));
    $("ack").onclick=async()=>{
      $("ack").disabled=true;
      const r=await api("/bets/"+win.id+"/ack",{});
      $("ack").disabled=false;
      if(!r.ok){$("ack").textContent="Retry acknowledgement";return;}
      $("ack").textContent="View in Bet History";cup.close();view="history";$("closeSlip").click();await refresh();
    };
  }
  let queued=false;
  async function refresh(){
    if(busy){queued=true;return;}
    busy=true;
    try{
      const [board,my]=await Promise.all([api(""),U.session.get()?api("/bets"):null]);
      if(board.ok)data=board.data;
      if(my?.ok)tickets=my.data;
      if(!my)tickets={open:[],history:[],wins:[]};
      render();slip();celebrate();
      if(!board.ok)$("notice").textContent="Fixture updates unavailable. Retrying…";
    }finally{busy=false;if(queued){queued=false;void refresh();}}
  }
  const client=document.createElement("script");
  client.src=U.paymentBase+"/api/football-io/socket.io.js";
  client.onload=()=>window.io(U.paymentBase||location.origin,{path:"/api/football-io"}).on("football:update",refresh);
  document.head.append(client);
  refresh();setInterval(refresh,10000);
  setInterval(()=>{
    for(const f of data.fixtures)if(f.status==="LIVE")f.seconds=Number(f.seconds||0)+1;
    for(const s of tickets.open)for(const l of s.legs)if(l.status==="LIVE")l.seconds++;
    if(data.fixtures.some(live)||view==="open")render();
  },1000);
})();
