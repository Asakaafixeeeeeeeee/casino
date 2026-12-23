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
    return (f.simulated&&live(f)&&f.running===false?"Paused":matchTime(f))+(f.markets?.some(m=>m.estimate)?" | WINBCASINO estimates":"");
  }
  function matchTime(f) {
    if(f.status==="LIVE" && String(f.id).startsWith("sm-")) return f.minute==null?"LIVE":"LIVE "+f.minute+"'";
    if(f.status==="SCHEDULED") return new Date(f.starts_at).toLocaleString("en-GB",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"Africa/Accra"});
    if(f.status==="HALF_TIME") return "HT";
    if(f.status!=="LIVE") return f.status.replace("_"," ");
    const s = Number(f.seconds || 0), m = Math.floor(s/60), pad = n => String(n).padStart(2,"0");
    const cap = f.half===1 ? 45 : 90;
    const shown = f.half && m>=cap ? cap+"+"+(m-cap+1)+"'" : pad(m)+":"+pad(s%60);
    return "LIVE "+(f.half===1?"1H ":f.half===2?"2H ":"")+shown+(f.running===false?" Paused":"");
  }
  const ICON={GOAL:"Goal",OWN_GOAL:"Own goal",PENALTY:"Penalty",PENALTY_MISSED:"Penalty missed",YELLOW_CARD:"Yellow card",RED_CARD:"Red card",FOUL:"Foul",CORNER:"Corner",VAR:"VAR"};
  const timeline = f => (f.events||[]).filter(e=>e.kind!=="CORNER"&&e.kind!=="FOUL").slice(-4).map(e=>
    `<span class="${e.team}">${ICON[e.kind]||esc(e.kind)} ${e.minute}'${e.player?" "+esc(e.player):""}</span>`).join("");
  const photo = src => /^(https:\/\/|data:image\/(png|jpeg|webp);base64,|\/api\/football\/)/.test(src)
    ? `<img alt="" src="${esc(src.startsWith("/api/football/")?U.paymentBase+src:src)}">` : "";
  const lockedIcon = '<svg role="img" aria-label="Locked" width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="9" width="12" height="9" rx="2"/><path d="M6 9V6a4 4 0 0 1 8 0v3M10 12v3"/></svg>';
  const outcomeRank = m => ({"1":0,home:0,x:1,draw:1,"2":2,away:2})[String(m.name).toLowerCase()] ?? 3;
  const byPrice=new Map();
  function markSelections(){
    const ids=new Set(picks.map(p=>p.id));
    for(const button of document.querySelectorAll("[data-pick]")){
      button.classList.toggle("selected",ids.has(button.dataset.pick));
    }
  }
  function odds(f,key) {
    const options = (f.markets||[]).filter(m=>m.key===key);
    if(key==="1X2") options.sort((a,b)=>outcomeRank(a)-outcomeRank(b));
    return `<div class="prices">${options.map(m=>
      `<button ${m.estimate?'disabled title="WINBCASINO estimate only"':f.simulated?(m.locked?"":sim.attr(f,key,m.name,m.odds)):`data-pick="${esc(m.id)}"`} class="odd ${picks.some(p=>p.id===m.id)?"selected":""}" ${m.locked||(!f.simulated&&!data.wagering_enabled)?"disabled":""}><span>${esc(m.name)}</span>${m.locked?lockedIcon:Number(m.odds).toFixed(2)}</button>`
    ).join("")||'<span>—</span>'}</div>`;
  }
  function game(f) {
    const keys = [...new Set((f.markets||[]).map(m=>m.key))];
    const events = live(f) ? timeline(f) : "";
    const key = keys.includes(market)?market:keys[0];
    return `<article class="game" ${live(f)?`data-details="${esc(f.id)}"`:""}><small class="${live(f)?"live":""}"><span data-match-time="${esc(f.id)}">${esc(clock(f))}</span> ${f.source==="custom"?" · Custom":""}
      <button data-expand="${esc(f.id)}">${expanded===f.id?"Close":"+"+keys.length+" Markets"}</button></small>
      <div class="teams">${["home","away"].map(side=>`<div>${photo(f[side+"_team_logo"])}${esc(f[side+"_team"])}<b>${esc(f[side+"_score"])}</b></div>`).join("")}</div>
      <div class="gameOdds">${key&&key!==market?`<small>${esc(key)}</small>`:""}${odds(f,key)}</div>
      ${events?`<div class="timeline">${events}</div>`:""}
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
  const formats=new Map();
  function localTime(f,opts){
    const key=JSON.stringify(opts);
    if(!formats.has(key))formats.set(key,new Intl.DateTimeFormat("en-US",{...opts,timeZone:"Africa/Accra"}));
    return formats.get(key).format(new Date(f.starts_at));
  }
  const sim=simulationSlip({esc,go});
  const details=pendingDetails({sim,esc,photo,odds,localTime,live,clock,openCount:()=>tickets.open.length});
  const updateSearch=fixtureSearch({esc,live,clock,odds,sim,details});
  function sampleRow(f){
    const cells=k=>f.lines[k].map((v,i)=>`<button ${sim.attr(f,k,labels[k][i],v)} title="${labels[k][i]}">${v.toFixed(2)}</button>`).join("");

    return `<article class="sample" data-details="${esc(f.id)}">
      <div class="meta"><strong>HOT </strong><time>${localTime(f,{hour:"numeric",minute:"2-digit"})}</time>
      <span>ID ${f.id.slice(5)}</span><span>${esc(f.country)} - ${esc(f.league)}</span></div>
      <div class="lineup"><div>${esc(f.home_team)}<br>${esc(f.away_team)}</div><div class="quote">${cells(line)}</div></div>
      <button>+${details.count(f)} markets &rsaquo;</button>
    </article>`;
  }
  let limit=50;
  function schedule(rows){
    const choices=[...new Set(rows.map(f=>f.country).filter(Boolean))].sort();
    const tabs=(values,key,current)=>values.map(k=>`<button data-${key}="${esc(k)}" class="${current===k?"on":""}">${esc(k)}</button>`).join("");
    const today=new Date().toISOString().slice(0,10);
    let count=0,day="",content="";
    for(const f of rows.sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at))){
      if(scheduleTab==="Today"&&f.starts_at.slice(0,10)!==today)continue;
      if(scheduleTab==="Countries"&&country&&country!==f.country)continue;
      if(++count>limit)break;
      const date=localTime(f,{weekday:"long",month:"2-digit",day:"2-digit"});
      if(date!==day){day=date;content+=`<h3>${esc(day)}</h3>`;}
      content+=`<div data-details="${esc(f.id)}"><button class="comp">${f.source==="simulation"?"":esc(f.country)+" · "}${esc(f.league)} &rsaquo;</button>${game(f)}</div>`;
    }
    return `<section class="schedule">
      <div class="sportTitle">Sports <b>Football</b></div>
      <div class="strip period">${tabs(["Highlights","Today","Countries"],"period",scheduleTab)}</div>
      ${scheduleTab==="Countries"?'<div class="strip">'+tabs(["",...choices],"nation",country).replace('></button>','>All</button>')+'</div>':""}
      ${content||'<div class="empty">No upcoming matches in this view.</div>'}${count>limit?'<button class="events" data-more-fixtures>Show more matches</button>':''}</section>`;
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
  // Only advance the banner itself, after ten seconds without interaction.
  const reducedMotion=matchMedia("(prefers-reduced-motion: reduce)");
  let slideTimer,dragging=false,hovering=false;
  function scheduleSlide(){
    clearTimeout(slideTimer);
    if(document.hidden||reducedMotion.matches||dragging||hovering||slider.matches(":focus-within"))return;
    slideTimer=setTimeout(()=>{
      const bounds=slider.getBoundingClientRect();
      if(bounds.bottom>0&&bounds.top<innerHeight&&!document.querySelector("dialog[open]")&&
          slider.children.length>1&&slider.scrollWidth>slider.clientWidth)moveGames(1);
      scheduleSlide();
    },10000);
  }
  slider.addEventListener("pointerenter",e=>{hovering=e.pointerType==="mouse";scheduleSlide();});
  slider.addEventListener("pointerleave",()=>{hovering=false;scheduleSlide();});
  slider.addEventListener("pointerdown",()=>{dragging=true;scheduleSlide();});
  for(const event of ["pointerup","pointercancel"])window.addEventListener(event,()=>{
    if(dragging){dragging=false;scheduleSlide();}
  });
  slider.addEventListener("scroll",scheduleSlide,{passive:true});
  slider.addEventListener("focusin",scheduleSlide);
  slider.addEventListener("focusout",()=>queueMicrotask(scheduleSlide));
  reducedMotion.addEventListener("change",scheduleSlide);
  document.addEventListener("visibilitychange",scheduleSlide);
  scheduleSlide();
  let ticketError=false;
  function go(next){
    if($("fixtureSearch").open)$("fixtureSearch").close();
    view=next;
    render();
    window.scrollTo({top:0,behavior:"instant"});
  }
  const listTickets=ticketList({esc,ghs,live,clock,samples,practice,go});
  function updateStrip(id,html){
    const strip=$(id);
    if(strip.dataset.rendered===html)return;
    const x=strip.scrollLeft;
    strip.innerHTML=html;
    strip.scrollLeft=x;
    strip.dataset.rendered=html;
  }
  let lastSchedule="";
  function render(){
    const rows=data.fixtures.filter(f=>!f.demo&&!f.simulated&&!/^(demo-|sim-)/i.test(f.id)&&!["WIN B QA","MoolreBet QA","WINBCASINO QA"].includes(f.league));
    const mine = ["open","history"].includes(view);
    window.showScriptedReplays(data.replays||[],view==='all'&&!competition&&!league&&!$('search').value);
    document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("on",b.dataset.view===view));
    $("filterName").hidden=!competition;
    $("filterName").textContent=competition+"  "+(competition==="England"?"Premier League":"La Liga")+"  \u00d7";
    $("liveCount").textContent=rows.filter(live).length;

    $("markets").style.display = mine?"none":"flex";
    const feed=rows;
    sim.update(feed,false);
    details.update(feed);
    updateSearch(feed,data.enabled!==undefined);
    $("soonCount").textContent=feed.filter(f=>f.status==="SCHEDULED").length;
    const list = ["",...new Set(feed.map(f=>f.league).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    updateStrip("leagues",list.map(l=>`<button data-league="${esc(l)}" class="${league===l?"on":""}">${esc(l||"All competitions")}</button>`).join(""));
    document.body.classList.toggle("ticketMode",mine);
    $("ticketList").hidden=!mine;
    const openButton=document.querySelector('.dock [data-view="open"]');
    openButton.dataset.total=tickets.open.length||"";
    if(mine||$("ticketList").childElementCount)listTickets({view,tickets,simRows:[],demo:false,visible:mine,signed:!!U.session.get(),error:ticketError});
    if(mine)return;
    const tabs = [...new Set(["1X2","Double Chance","Over/Under 2.5","BTTS",...rows.filter(f=>!f.simulated).flatMap(f=>(f.markets||[]).map(m=>m.key))])];
    updateStrip("markets",tabs.map(k=>`<button data-market="${esc(k)}" class="${market===k?"on":""}">${esc(k)}</button>`).join(""));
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
      const name = [f.simulated?"":f.country,f.league].filter(Boolean).join(" · ");
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name).push(f);
    }
    let board=[...groups].map(([name,fs])=>`<div class="comp">${photo(fs[0].logo)}${esc(name)}</div>${fs.map(game).join("")}`).join("");
    const showSchedule=!["results","live"].includes(view)&&data.enabled!==false;
    const scheduleKey=JSON.stringify([market,expanded,view,showSchedule,limit,scheduleTab,country,line,data.wagering_enabled,upcoming]);
    if(showSchedule&&$("matches").querySelector(".schedule")&&scheduleKey===lastSchedule){
      $("liveRows").innerHTML=board;
      const link=$("matches").querySelector(".events");
      if(link)link.textContent="All Live Events "+rows.filter(live).length+" ›";
      return;
    }
    lastSchedule=scheduleKey;
    if(view==="live"&&data.provider?.message)board=`<div class="empty">${esc(data.provider.message)}</div>`+board;
    if(!board&&!showSchedule){$("matches").innerHTML=`<div class="empty">${data.enabled===false?"Football is currently unavailable.":"No matches in this view."}</div>`;return;}
    $("matches").innerHTML='<div id="liveRows">'+board+'</div>'+(view==="all"?`<button class="events" data-view="live">All Live Events ${rows.filter(live).length} ›</button>`:"")+(showSchedule?schedule(upcoming):"")||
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
  const inMatch=window.matchSlip(()=>picks);
  $("showSlip").onclick=()=>$("pendingDetails").open?inMatch.expand():$("slip").classList.add("visible");
  $("inlineSlip").onclick=()=>{ $("showSlip").click(); $("slip").scrollIntoView({block:"nearest"}); };
  $("closeSlip").onclick=()=>{inMatch.close();$("slip").classList.remove("visible");};
  document.addEventListener("click",e=>{
    if(e.target.closest("[data-more-fixtures]")){limit+=50;render();return;}

    const row=e.target.closest("[data-details]");
    if(row&&!e.target.closest("[data-pick]"))return details.open(row.dataset.details);
    const b=e.target.closest("button");
    if(!b)return;
    const d=b.dataset;
    if(d.cashout){
      receipts.cash(tickets.open.find(t=>String(t.id)===d.cashout),Number(d.amount));
      return;
    }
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
      const f=byPrice.get(d.pick)?.fixture;
      if(!f || f.simulated || f.markets.some(m=>m.estimate))return;
      const m=f.markets.find(m=>m.id===d.pick), selected=picks.some(p=>p.id===m.id);
      picks=picks.filter(p=>p.fixture!==f.id);
      if(!selected)picks.push({...m,fixture:f.id,match:f.home_team+" v "+f.away_team});
      resetKey();slip();markSelections();return;
    } else if(d.remove&&!sending){picks=picks.filter(p=>p.id!==d.remove);resetKey();slip();markSelections();return;}
    else return;
    render();
  });
  const draftKey="sports-slip:"+ (U.session.get()?.phone||"guest");
  let key;
  try{
    const draft=JSON.parse(sessionStorage.getItem(draftKey));
    if(draft?.picks?.length&&typeof draft.key==="string"){
      picks=draft.picks;key=draft.key;
      $("stake").value=draft.stake||"";
    }
  }catch{}
  function resetKey(){key=crypto.randomUUID();$("notice").textContent="";}
  function slip(){
    try{
      if(picks.length)sessionStorage.setItem(draftKey,JSON.stringify({picks,key,stake:$("stake").value}));
      else sessionStorage.removeItem(draftKey);
    }catch{}
    document.querySelectorAll(".count").forEach(b=>b.textContent=sim.count()||picks.length);
    $("showSlip").hidden=false;
    $("codeHub").hidden=!!picks.length;
    $("picks").hidden=!picks.length;
    $("checkout").hidden=!picks.length;
    $("picks").innerHTML=picks.length?`<div class="comp">${picks.length===1?"Single":"Multiple"}</div>`+picks.map(p=>
      `<div class="ticket"><button data-remove="${esc(p.id)}" aria-label="Remove">×</button><b>${esc(p.name)} @ ${Number(p.odds).toFixed(2)}</b><br>${esc(p.key)} · ${esc(p.match)}${p.score?" (at load: "+esc(p.score)+")":""}</div>`).join(""):'<div class="empty">Your betslip is empty.<br>Select odds to add a bet.</div>';
    const total=picks.reduce((a,p)=>a*Number(p.odds),1);
    $("return").innerHTML=`Total odds <b>${total.toFixed(2)}</b><br>Potential return <b>${ghs(total*Number($("stake").value))}</b>`;
    const changed=picks.some(p=>{
      const m=byPrice.get(String(p.id))?.market;
      return !m||m.locked||Number(m.odds)!==Number(p.odds);
    });
    $("bookBet").disabled=sending||changed||!data.wagering_enabled;
    $("place").disabled=sending||changed||!data.wagering_enabled||!$("stake").value||!$("stake").validity.valid;
    $("place").textContent=changed?"Prices changed · reselect":sending?"Placing…":"Place Bet";
    inMatch.paint();
  }
  $("stake").oninput=()=>{resetKey();slip();};
  $("place").onclick=async()=>{
    if(sending)return;
    if(!U.session.get())return $("notice").textContent="Sign in to place your bet.";
    if(!data.wagering_enabled||$("place").disabled)return;
    sending=true;$("stake").disabled=true;slip();
    const accepted=picks.slice(),stake=Number($("stake").value);
    const r=await api("/bets",{key,stake:Number($("stake").value),picks:picks.map(p=>({id:p.id,odds:Number(p.odds)}))});
    sending=false;$("stake").disabled=false;
    if(r.ok){
      picks=[];markSelections();resetKey();$("stake").value="";
      $("closeSlip").click();
      receipts.placed(accepted,stake,r.data);
      U.refreshBalance();
    }
    $("notice").textContent=r.ok?"Bet accepted":r.data.message||"Check Open Bets before retrying.";
    slip();await refresh();
  };
  const bookings=window.sportsBookings({api,esc,read:()=>picks,apply:lines=>{
    if(sending||picks.length)return false;
    picks=lines;
    $("stake").value="";
    resetKey();slip();markSelections();
    return true;
  }});
  const receipts=window.betReceipts({api,ghs,esc,bookings,refresh:()=>{refreshTickets();refresh();},
    openBets(){ $("pendingDetails").close();go("open");refreshTickets(); },
    restore(lines){
      if(sending||picks.length||sim.count())return "Your betslip is in use. Clear it before loading these matches.";
      const next=[];
      for(const line of lines){
        const item=byPrice.get(String(line.line_id||line.id));
        if(!item)continue;
        const {fixture:f,market:m}=item;
        if(m.locked||m.estimate||f.simulated||!data.wagering_enabled||!Number(m.odds))continue;
        if(line.game_id && (String(f.id)!==String(line.game_id)||f.status!=="SCHEDULED"||Date.parse(f.starts_at)<=Date.now()))continue;
        if(!line.game_id && f.status!=="SCHEDULED"&&!live(f))continue;
        next.push({...m,fixture:f.id,match:f.home_team+" v "+f.away_team});
      }
      if(!next.length)return "These selections are no longer available.";
      $("pendingDetails").close();
      league=competition=country=$("search").value="";
      scheduleTab="Highlights";
      picks=next;$("stake").value="";resetKey();go("all");slip();markSelections();
      $("notice").textContent=next.length+" of "+lines.length+" selections loaded. Review current odds before staking.";
      $("showSlip").click();
    }
  });
  window.addEventListener("football:ack",refresh);
  function celebrate(){
    if(tickets.wins.length)window.dispatchEvent(new Event("football:check-win"));
  }
  async function publicBoard(){
    const ctrl=new AbortController();
    const timer=setTimeout(()=>ctrl.abort(),15000);
    try{
      const r=await fetch(U.paymentBase+"/api/football",{credentials:"omit",signal:ctrl.signal});
      return r.ok?{ok:true,data:await r.json()}:{ok:false};
    }catch{return {ok:false};}finally{clearTimeout(timer);}
  }
  let ticketVersion=0,paintedVersion=0;
  async function refreshTickets(){
    const version=++ticketVersion;
    const session=U.session.get();
    const my=session?await api("/bets"):null;
    if(session?.token!==U.session.get()?.token)return;
    if(version<=paintedVersion)return;
    paintedVersion=version;
    ticketError=!!my&&!my.ok;
    if(my?.ok)tickets=my.data;
    if(!my)tickets={open:[],history:[],wins:[]};
    const openButton=document.querySelector('.dock [data-view="open"]');
    openButton.dataset.total=tickets.open.length||"";
    if(["open","history"].includes(view))render();
    celebrate();
  }
  const snapshotKey="public-upcoming-v1:"+U.paymentBase;
  const statusLine=$("boardStatus");
  function rememberSchedule(board){
    try{
      const fixtures=board.fixtures.filter(f=>f.status==="SCHEDULED"&&Date.parse(f.starts_at)>Date.now())
        .sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)).slice(0,50)
        .map(({id,home_team,away_team,starts_at,league,country,source,home_team_logo,away_team_logo,markets})=>({
          id,home_team,away_team,starts_at,league,country,source,home_team_logo,away_team_logo,
          status:"SCHEDULED",events:[],markets:(markets||[]).map(({key,name})=>({key,name,locked:true}))
        }));
      sessionStorage.setItem(snapshotKey,JSON.stringify({at:Date.now(),fixtures}));
    }catch{/* Browsing without storage still uses the live feed. */}
  }
  function showRecentSchedule(){
    try{
      const saved=JSON.parse(sessionStorage.getItem(snapshotKey));
      if(!saved||Date.now()-saved.at>300000)return;
      const fixtures=saved.fixtures.filter(f=>Date.parse(f.starts_at)>Date.now());
      if(!fixtures.length)return;
      data={fixtures,wagering_enabled:false,enabled:true,provider:{},replays:[]};
      statusLine.textContent="Recent schedule - Updating live scores and odds...";
      statusLine.hidden=false;
      render();slip();
    }catch{/* Ignore obsolete or incomplete snapshots. */}
  }
  let queued=false;
  async function refresh(){
    if(busy){queued=true;return;}
    busy=true;
    try{
      void refreshTickets();
      const early=await window.firstFootballBoard;
      window.firstFootballBoard=null;
      const board=early?.ok&&Date.now()-early.at<5000?early:await publicBoard();
      if(board.ok){
        data=board.data;
        statusLine.hidden=true;
        data.fixtures=data.fixtures.filter(f=>!String(f.id).startsWith("practice-"));
      }
      if(board.ok){
        byPrice.clear();
        for(const fixture of data.fixtures)for(const market of fixture.markets||[]){
          if(market.id!=null)byPrice.set(String(market.id),{fixture,market});
        }
      }
      // Hold the visible fixture in place when a row above it moves to live.
      const anchor=Array.from(document.querySelectorAll("#matches .schedule [data-details]")).find(el=>{
        const rect=el.getBoundingClientRect();
        return rect.top>0&&rect.top<innerHeight;
      });
      const top=anchor?.getBoundingClientRect().top;
      render();slip();markSelections();
      if(anchor&&!anchor.isConnected&&!document.querySelector("dialog[open]")){
        const next=document.querySelector('#matches .schedule [data-details="'+CSS.escape(anchor.dataset.details)+'"]');
        if(next)window.scrollBy({top:next.getBoundingClientRect().top-top,behavior:"instant"});
      }
      if(board.ok){
        bookings.ready();
        const latest=data;
        setTimeout(()=>{if(data===latest)rememberSchedule(latest);},50);
      }else{
        statusLine.textContent="Waiting for the football feed. Retrying...";
        statusLine.hidden=false;
      }
      if(!board.ok)$("notice").textContent="Fixture updates unavailable. Retrying…";
    }finally{busy=false;if(queued){queued=false;void refresh();}}
  }
  if(location.hash==="#open")setTimeout(()=>go("open"),0);
  const client=document.createElement("script");
  client.src=U.paymentBase+"/api/football-io/socket.io.js";
  client.onload=()=>window.io(U.paymentBase||location.origin,{path:"/api/football-io"}).on("football:update",refresh);
  document.head.append(client);
  showRecentSchedule();
  refresh();setInterval(refresh,10000);
  setInterval(()=>{
    const step=f=>{
      if(f.status!=="LIVE"||f.running===false)return;
      const cap=f.half===1?(45+Number(f.extra1||0))*60:f.half===2?(90+Number(f.extra||0))*60:Infinity;
      f.seconds=Math.min(cap,Number(f.seconds||0)+1);
    };
    data.fixtures.forEach(step);
    for(const s of tickets.open){
      s.legs.forEach(step);
      if(s.legs.some(l=>l.status==="LIVE"&&Number(l.seconds)>=89*60))s.cashout=null;
    }
    if(view==="open"||details.simulating())render();
    else {
      const byId=new Map(data.fixtures.filter(live).map(f=>[String(f.id),f]));
      for(const el of document.querySelectorAll("[data-match-time]")){
        const f=byId.get(el.dataset.matchTime);
        if(f)el.textContent=clock(f);
      }
    }
  },1000);
})();
