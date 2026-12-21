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
  let competition="";
  const live = f => ["LIVE","HALF_TIME"].includes(f.status);
  function clock(f) {
    if(f.status==="SCHEDULED") return new Date(f.starts_at).toLocaleString("en-GB",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"Africa/Accra"});
    if(f.status==="HALF_TIME") return "HT";
    if(f.status!=="LIVE") return f.status.replace("_"," ");
    const s = Number(f.seconds || 0), m = Math.floor(s/60), pad = n => String(n).padStart(2,"0");
    const cap = f.half===1 ? 45 : 90;
    const shown = f.half && m>=cap ? cap+"+"+(m-cap+1)+"'" : pad(m)+":"+pad(s%60);
    return "LIVE "+(f.half===1?"1H ":f.half===2?"2H ":"")+shown+(f.running===false?" ⏸":"");
  }
  const ICON={GOAL:"⚽",OWN_GOAL:"⚽ OG",PENALTY:"⚽ P",PENALTY_MISSED:"❌ P",YELLOW_CARD:"🟨",RED_CARD:"🟥",FOUL:"Foul",CORNER:"⛳",VAR:"📺 VAR"};
  const timeline = f => (f.events||[]).filter(e=>e.kind!=="CORNER"&&e.kind!=="FOUL").slice(-4).map(e=>
    `<span class="${e.team}">${ICON[e.kind]||esc(e.kind)} ${e.minute}'${e.player?" "+esc(e.player):""}</span>`).join("");
  const photo = src => /^(https:\/\/|data:image\/(png|jpeg|webp);base64,|\/api\/football\/)/.test(src)
    ? `<img loading="lazy" alt="" src="${esc(src.startsWith("/")?U.paymentBase+src:src)}">` : "";
  function odds(f,key) {
    return `<div class="prices">${(f.markets||[]).filter(m=>m.key===key).map(m=>
      `<button ${f.simulated?(m.locked?"":sim.attr(f,key,m.name,m.odds)):`data-pick="${esc(m.id)}"`} class="odd ${picks.some(p=>p.id===m.id)?"selected":""}" ${m.locked||(!f.simulated&&!data.wagering_enabled)?"disabled":""}><span>${esc(m.name)}</span>${m.locked?"🔒":Number(m.odds).toFixed(2)}</button>`
    ).join("")||'<span>—</span>'}</div>`;
  }
  function game(f) {
    const keys = [...new Set((f.markets||[]).map(m=>m.key))];
    const key = keys.includes(market)?market:keys[0];
    return `<article class="game" ${live(f)?`data-details="${esc(f.id)}"`:""}><small class="${live(f)?"live":""}">${practice.includes(f)?`<span data-clock="${f.id}">${demoClock(f)}</span>`:esc(clock(f))} ${f.source==="custom"?" · Custom":""}
      <button data-expand="${esc(f.id)}">${expanded===f.id?"Close":"+"+keys.length+" Markets"}</button></small>
      <div class="teams">${["home","away"].map(side=>`<div>${photo(f[side+"_team_logo"])}${esc(f[side+"_team"])}<b>${esc(f[side+"_score"])}</b></div>`).join("")}</div>
      ${live(f)&&f.events?.length?`<div class="timeline">${timeline(f)}</div>`:""}
      <div>${key&&key!==market?`<small>${esc(key)}</small>`:""}${odds(f,key)}</div>
      ${expanded===f.id?`<div class="more">${keys.map(k=>`<div class="marketTitle">${esc(k)}</div>${odds(f,k)}`).join("")||"No open markets"}</div>`:""}</article>`;
  }
  // Temporary, display-only samples. Never added to data.fixtures or the betslip.
  const extraFixtures=[
    ["England","Premier League","London City|Mersey Town|York Athletic|Brighton Vale|Bristol Park|Oxford Rovers"],
    ["Spain","La Liga","Madrid Norte|Sevilla Azul|Valencia Mar|Bilbao Unido|Malaga Sur|Vigo FC"],
    ["Ghana","Premier League","Takoradi Stars|Tamale Lions|Tema United|Ho City|Cape Coast Stars|Sunyani FC"],
    ["Germany","Bundesliga","Berlin SC|Munich West|Bremen 04|Hamburg Union|Dortmund City|Köln SV"],
    ["Italy","Serie A","Milano Verde|Roma City|Torino SC|Parma Calcio|Napoli Blu|Verona United"],
    ["France","Ligue 1","Paris Nord|Lyon SC|Nice FC|Monaco Sud|Lille City|Lens Union"],
    ["Portugal","Primeira Liga","Lisboa SC|Porto Azul|Braga FC|Faro United|Madeira City|Coimbra AC"],
    ["Netherlands","Eredivisie","Ajax Park|Rotterdam SC|Utrecht City|Eindhoven West|Alkmaar FC|Breda United"],
    ["Brazil","Serie A","Rio Verde|Santos Azul|Recife SC|Bahia FC|Porto Sul|Sao Paulo City"],
    ["South Africa","Premiership","Cape Town City|Durban FC|Soweto Stars|Pretoria SC|East London FC|Jozi United"]
  ].flatMap(([country,league,clubs],j)=>{
    const names=clubs.split("|");
    return [0,1,2].map(k=>{
      const i=j*3+k,home=.26+(i*7%29)/100,draw=.24+(i%5)/100;
      return [62000+i,country,league,names[2*k],names[2*k+1],.95/home,.95/draw,.95/(1-home-draw)];
    });
  });
  const samples=[
    [28114,"Australia","A-League","Macarthur FC","Central Coast Mariners",1.81,3.90,4.10],
    [34129,"Azerbaijan","Premier League","Imisli FK","Sabah Masazir",9.80,5.60,1.25],
    [33515,"Saudi Arabia","Saudi Pro League","Al-Riyadh SC","Al-Hilal SFC",20,11.50,1.09],
    [10392,"Türkiye","Super Lig","Trabzonspor","Kocaelispor",1.52,4.67,5.80],
    [50726,"Ghana","Premier League","Accra Lions","Kumasi Stars",2.15,3.25,3.40],...extraFixtures
  ].map(([id,country,league,home_team,away_team,a,x,b],i)=>({
    id:"demo-"+id,country,league,home_team,away_team,status:"SCHEDULED",demo:true,
    starts_at:new Date(Math.ceil(Date.now()/900000)*900000+([30,80,145,210,300][i]??(300+(i-4)*30))*60000).toISOString(),
    lines:{"1X2":[a,x,b],"O/U 2.5":[1.85+(i%5)*.03,1.95-(i%5)*.03],"DC":[1/a+1/x,1/a+1/b,1/x+1/b].map(n=>Math.max(1.01,1/n)),"BTTS":[1.78+(i%5)*.05,2.02-(i%5)*.05]}
  }));
  let scheduleTab="Highlights",line="1X2",country="";
  const labels={"1X2":["1","X","2"],"O/U 2.5":["Over","Under"],DC:["1X","12","X2"],BTTS:["Yes","No"]};
  const localTime=(f,opts)=>new Date(f.starts_at).toLocaleString("en-US",{...opts,timeZone:"Africa/Accra"});
  const sim=simulationSlip({esc,go});
  const details=pendingDetails({sim,esc,photo,odds,localTime,live,clock,openCount:()=>tickets.open.length+sim.tickets().length});
  const updateSearch=fixtureSearch({esc,live,clock,odds,sim,details});
  function sampleRow(f){
    const cells=k=>f.lines[k].map((v,i)=>`<button ${sim.attr(f,k,labels[k][i],v)} title="${labels[k][i]}">${v.toFixed(2)}</button>`).join("");

    return `<article class="sample" data-details="${esc(f.id)}">
      <div class="meta"><strong>HOT 🔥</strong><time>${localTime(f,{hour:"numeric",minute:"2-digit"})}</time>
      <span>ID ${f.id.slice(5)}</span><span>${esc(f.country)} - ${esc(f.league)}</span></div>
      <div class="lineup"><div>${esc(f.home_team)}<br>${esc(f.away_team)}</div><div class="quote">${cells(line)}</div></div>
      <button>+${details.count(f)} markets &rsaquo;</button>
    </article>`;
  }
  function schedule(rows,demo){
    const choices=[...new Set(rows.map(f=>f.country).filter(Boolean))].sort();
    const tabs=(values,key,current)=>values.map(k=>`<button data-${key}="${esc(k)}" class="${current===k?"on":""}">${esc(k)}</button>`).join("");
    const today=new Date().toISOString().slice(0,10);
    let day="",content="";
    for(const f of rows.sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at))){
      if(scheduleTab==="Today"&&f.starts_at.slice(0,10)!==today)continue;
      if(scheduleTab==="Countries"&&country&&country!==f.country)continue;
      const date=localTime(f,{weekday:"long",month:"2-digit",day:"2-digit"});
      if(date!==day){day=date;content+=`<h3>${esc(day)}</h3>`;}
      content+=f.demo?sampleRow(f):`<div data-details="${esc(f.id)}"><button class="comp">${esc(f.country)} · ${esc(f.league)} &rsaquo;</button>${game(f)}</div>`;
    }
    return `<section class="schedule">
      <div class="sportTitle">Sports <b>Football</b>${demo?"<small>SIM · Test credits</small>":""}</div>
      <div class="strip period">${tabs(["Highlights","Today","Countries"],"period",scheduleTab)}</div>
      ${scheduleTab==="Countries"?'<div class="strip">'+tabs(["",...choices],"nation",country).replace('></button>','>All</button>')+'</div>':""}
      ${demo?`<div class="strip">${tabs(Object.keys(labels),"line",line)}</div>
      <div class="lineup legend"><div></div><div class="quote">${labels[line].map(x=>"<span>"+x+"</span>").join("")}</div></div>`:""}
      ${content||'<div class="empty">No upcoming matches in this view.</div>'}</section>`;
  }
  const liveStart=Date.now();
  const practice=[
    ["Ghana","Premier League","Tema City","Cape Coast FC",1,0,16],
    ["England","Premier League","Northbridge","Eastford",1,1,38],
    ["Spain","La Liga","Real Costa","Deportivo Azul",0,2,63],
    ["Italy","Serie A","Firenze Red","Torino Blue",0,0,12],
    ["Germany","Bundesliga","Berlin Eagles","Bavaria FC",2,1,52],
    ["France","Ligue 1","Lyon Stars","Paris Athletic",0,1,32],
    ["Ghana","Premier League","Kumasi City","Osu Wanderers",2,2,71],
    ["Portugal","Primeira Liga","Porto City","Lisbon Stars",1,0,23]
  ].map(([country,league,home_team,away_team,home_score,away_score,minute],i)=>({
    country,league,home_team,away_team,home_score,away_score,minute,id:"preview-"+i,
    status:"LIVE",starts_at:new Date(liveStart-minute*60000).toISOString(),
    simulated:true,initial:[home_score,away_score],share:[.54,.50,.45,.52,.56,.47,.51,.48][i],markets:[]
  }));
  function demoClock(f){return clock(f);}
  const slider=$("featured");
  function moveGames(direction){
    const step=slider.children[1].offsetLeft-slider.children[0].offsetLeft;
    const last=slider.scrollWidth-slider.clientWidth;
    const left=direction<0&&slider.scrollLeft<3?last:direction>0&&slider.scrollLeft>=last-3?0:slider.scrollLeft+direction*step;
    slider.scrollTo({left,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  }
  $("prevGame").onclick=()=>moveGames(-1);
  $("nextGame").onclick=()=>moveGames(1);
  let paused=false, nextSlide=Date.now()+10000;
  slider.addEventListener("pointerdown",()=>paused=true);
  for(const name of ["pointerup","pointercancel"]) window.addEventListener(name,()=>{
    if(paused){paused=false;nextSlide=Date.now()+10000;}
  });
  slider.addEventListener("scroll",()=>nextSlide=Date.now()+10000,{passive:true});
  setInterval(()=>{
    if(document.hidden||paused||Date.now()<nextSlide||slider.matches(":focus-within"))return;
    moveGames(1);
    nextSlide=Date.now()+10000;
  },250);
  let ticketError=false;
  function go(next){
    if($("fixtureSearch").open)$("fixtureSearch").close();
    view=next;
    render();
    window.scrollTo({top:0,behavior:"instant"});
  }
  const listTickets=ticketList({esc,ghs,live,clock,samples,practice,go});
  let lastSchedule="";
  function render(){
    const liveDemo=data.enabled===true&&data.wagering_enabled===false&&!data.fixtures.some(live);
    if(liveDemo)practice.forEach(f=>simulateFootball(f,Math.floor((Date.now()-liveStart)/1000)));
    const rows = liveDemo?data.fixtures.concat(practice):data.fixtures, mine = ["open","history"].includes(view);
    document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("on",b.dataset.view===view));
    $("filterName").hidden=!competition;
    $("filterName").textContent=competition+"  "+(competition==="England"?"Premier League":"La Liga")+"  \u00d7";
    $("liveCount").textContent=rows.filter(live).length;

    $("markets").style.display = mine?"none":"flex";
    const demo=data.wagering_enabled===false&&!rows.some(f=>f.status==="SCHEDULED")&&data.enabled===true;
    const feed=demo?rows.concat(samples):rows;
    sim.update(feed,data.enabled===true&&data.wagering_enabled===false);
    details.update(feed);
    updateSearch(feed,data.enabled!==undefined);
    $("soonCount").textContent=feed.filter(f=>f.status==="SCHEDULED").length;
    const list = ["",...new Set(feed.map(f=>f.league).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    $("leagues").innerHTML=list.map(l=>`<button data-league="${esc(l)}" class="${league===l?"on":""}">${esc(l||"All competitions")}</button>`).join("");
    document.body.classList.toggle("ticketMode",mine);
    $("ticketList").hidden=!mine;
    const openButton=document.querySelector('.dock [data-view="open"]');
    openButton.dataset.total=tickets.open.length+sim.tickets().length||"";
    if(mine||$("ticketList").childElementCount)listTickets({view,tickets,simRows:sim.tickets(),demo,visible:mine,signed:!!U.session.get(),error:ticketError});
    if(mine)return;
    const tabs = [...new Set(["1X2","Double Chance","Over/Under 2.5","BTTS",...rows.filter(f=>!f.simulated).flatMap(f=>(f.markets||[]).map(m=>m.key))])];
    $("markets").innerHTML=tabs.map(k=>`<button data-market="${esc(k)}" class="${market===k?"on":""}">${esc(k)}</button>`).join("");
    const groups = new Map();
    const upcoming=[];
    for(const f of feed){
      if(competition && !(competition==="England" ? /premier league/i.test(f.league) && (!f.country || /england/i.test(f.country)) : /la liga|laliga/i.test(f.league))) continue;
      if(league && f.league!==league || ![f.home_team,f.away_team,f.league,f.country].join(" ").toLowerCase().includes($("search").value.toLowerCase())) continue;
      const pending=f.status==="SCHEDULED";
      const until=Date.parse(f.starts_at)-Date.now();
      if(view==="hours" && !(pending && until>=0 && until<=10800000)) continue;
      if(view==="live"&&!live(f)||view==="pending"&&!pending||view==="results"&&(pending||live(f))||view==="all"&&!pending&&!live(f)||view==="today"&&f.starts_at.slice(0,10)!==new Date().toISOString().slice(0,10)) continue;
      if(pending){upcoming.push(f);continue;}
      const name = [practice.includes(f)?"DEMO":"",f.country,f.league].filter(Boolean).join(" · ");
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name).push(f);
    }
    const board=[...groups].map(([name,fs])=>`<div class="comp">${photo(fs[0].logo)}${esc(name)}</div>${fs.map(game).join("")}`).join("");
    const showSchedule=!["results","live"].includes(view)&&data.enabled!==false;
    const scheduleKey=JSON.stringify([market,expanded,view,showSchedule,demo,scheduleTab,country,line,upcoming]);
    if(demo&&$("matches").querySelector(".schedule")&&scheduleKey===lastSchedule){
      $("liveRows").innerHTML=board;
      const link=$("matches").querySelector(".events");
      if(link)link.textContent="All Live Events "+rows.filter(live).length+" ›";
      return;
    }
    lastSchedule=scheduleKey;
    if(!board&&!showSchedule){$("matches").innerHTML=`<div class="empty">${data.enabled===false?"Football is currently unavailable.":"No matches in this view."}</div>`;return;}
    $("matches").innerHTML='<div id="liveRows">'+board+'</div>'+(view==="all"?`<button class="events" data-view="live">All Live Events ${rows.filter(live).length} ›</button>`:"")+(showSchedule?schedule(upcoming,demo):"")||
      `<div class="empty">${data.enabled===false?"Football is currently unavailable.":"No matches in this view."}</div>`;
  }
  const sidebar=$("leagues").parentElement;
  function toggleMenu(open){
    sidebar.classList.toggle("azOpen",open);
    $("az").classList.toggle("on",open);
    $("az").setAttribute("aria-expanded",String(open));
  }
  $("az").onclick=()=>{
    if(document.body.classList.contains("ticketMode"))go("all");
    toggleMenu(!sidebar.classList.contains("azOpen"));
    sidebar.scrollIntoView({block:"start"});
  };
  $("search").oninput=render;
  $("showSlip").onclick=()=>$("slip").classList.add("visible");
  $("inlineSlip").onclick=()=>{ $("showSlip").click(); $("slip").scrollIntoView({block:"nearest"}); };
  $("closeSlip").onclick=()=>$("slip").classList.remove("visible");
  document.addEventListener("click",e=>{
    const row=e.target.closest("[data-details]");
    if(row&&!e.target.closest("[data-pick]"))return details.open(row.dataset.details);
    const b=e.target.closest("button");
    if(!b)return;
    const d=b.dataset;
    if(d.cashout){
      if(b.disabled||!confirm("Cash out this bet for "+ghs(d.amount)+"?"))return;
      b.disabled=true;
      api("/bets/"+d.cashout+"/cashout",{amount:Number(d.amount)}).then(async r=>{
        U.toast?.(r.ok?"Cashed out "+ghs(r.data.payout):(r.data?.message||"Cash out failed. Try again."),r.ok?"success":"error");
        if(r.ok)U.refreshBalance();
        await refresh();
      });
      return;
    }
    if(d.notify!==undefined){enableAlerts(b);return;}
    if(d.view==="open"||d.view==="history"){ $("closeSlip").click();go(d.view);return; }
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
    } else if(d.view){view=d.view;scheduleTab=view==="today"?"Today":"Highlights";country="";$("closeSlip").click();}
    else if(d.period){scheduleTab=d.period;country="";}
    else if(d.nation!==undefined)country=d.nation;
    else if(d.line)line=d.line;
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
    document.querySelectorAll(".count").forEach(b=>b.textContent=sim.count()||picks.length);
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
      offerAlerts();
    }
    $("notice").textContent=r.ok?"Bet accepted":r.data.message||"Check Open Bets before retrying.";
    slip();await refresh();
  };
  function ticket(s){
    return `<article class="ticket"><strong>${esc(s.status)} · ${s.legs.length===1?"Single":"Multiple"}</strong> · ${esc(new Date(s.created_at).toLocaleString("en-GB"))}
      ${s.legs.map(l=>`<div>${esc(l.match)} <b>${esc(l.home_score)} – ${esc(l.away_score)}</b> ${esc(clock(l))}<br>${esc(l.key)} · ${esc(l.name)} @ ${Number(l.odds).toFixed(2)}</div>`).join("")}
      Stake ${ghs(s.stake)} · ${s.status==="OPEN"?"Potential return "+ghs(s.potential):"Paid "+ghs(s.payout)}</article>`;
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
      ticketError=!!my&&!my.ok;
      if(my?.ok)tickets=my.data;
      if(!my)tickets={open:[],history:[],wins:[]};
      render();slip();celebrate();
      if(!board.ok)$("notice").textContent="Fixture updates unavailable. Retrying…";
    }finally{busy=false;if(queued){queued=false;void refresh();}}
  }
  // Phone notifications (installed app only): goals, cards, penalties, half time, full time and wins on matches you've staked.
  const installed=navigator.standalone===true||matchMedia("(display-mode: standalone)").matches;
  const canPush=installed&&"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;
  const key64=s=>Uint8Array.from(atob((s+"=".repeat((4-s.length%4)%4)).replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
  async function subscribed(){
    try{return Notification.permission==="granted"&&!!await (await navigator.serviceWorker.ready).pushManager.getSubscription();}catch{return false;}
  }
  async function enableAlerts(button){
    try{
      const k=await U.paymentApi("/api/support/push-key");
      if(!k.ok||!k.data?.key)throw Error("Notifications aren't available right now.");
      if(await Notification.requestPermission()!=="granted")throw Error("Notifications were not allowed on this device.");
      const reg=await navigator.serviceWorker.register("/sw.js").then(()=>navigator.serviceWorker.ready);
      const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key64(k.data.key)});
      const r=await U.paymentApi("/api/support/push-subscribe",{body:sub.toJSON()});
      if(!r.ok)throw Error("Couldn't turn notifications on. Try again.");
      button?.remove();
      U.toast?.("Match alerts are on: goals, cards, half time, full time and wins.","success");
    }catch(e){U.toast?.(e.message||"Could not enable notifications.","error");}
  }
  async function offerAlerts(){
    if(!canPush||!U.session.get()||Notification.permission==="denied"||document.getElementById("matchAlerts")||await subscribed())return;
    const b=document.createElement("button");
    b.id="matchAlerts";b.dataset.notify="";b.className="alerts";
    b.textContent="🔔 Turn on match alerts for your bets";
    $("ticketList").before(b);
  }
  if(location.hash==="#open")setTimeout(()=>go("open"),0);
  offerAlerts();
  const client=document.createElement("script");
  client.src=U.paymentBase+"/api/football-io/socket.io.js";
  client.onload=()=>window.io(U.paymentBase||location.origin,{path:"/api/football-io"}).on("football:update",refresh);
  document.head.append(client);
  refresh();setInterval(refresh,10000);
  setInterval(()=>{
    const step=f=>{
      if(f.status!=="LIVE"||f.running===false)return;
      const cap=f.half===1?(45+Number(f.extra1||0))*60:f.half===2?(90+Number(f.extra||0))*60:Infinity;
      f.seconds=Math.min(cap,Number(f.seconds||0)+1);
    };
    data.fixtures.forEach(step);
    for(const s of tickets.open)s.legs.forEach(step);
    if(data.fixtures.some(live)||view==="open"||document.querySelector("[data-clock]")||details.simulating())render();
  },1000);
})();
