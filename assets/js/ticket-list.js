// List previews stay local and cannot reach the betting endpoint.
function ticketList({esc,ghs,live,clock,samples,practice,go}){
  const root=document.getElementById("ticketList");
  let preview=false,filter="All",result="",date="",selected=null,previous="",state;
  const title={WIN:"Won",LOST:"Lost",VOID:"Void"};
  const codes=["WB24GH","WB38FC","WB72PL"].map((code,i)=>{
    const legs=samples.slice(4*i,4*i+4).map((f,j)=>{
      const pick=[0,2,0,1][j];
      return {match:f.home_team+" vs "+f.away_team,name:["Home","Draw","Away"][pick],odds:+f.lines["1X2"][pick].toFixed(2),time:clock(f)};
    });
    return {code,legs,total:legs.reduce((v,l)=>v*l.odds,1).toFixed(2)};
  });
  const examples=["WIN","LOST","LOST","VOID","WIN","WIN"].map((status,i)=>{
    const placed=Date.now()-86400000*[1,1,3,3,5,6][i];
    const stake=[1,1,100,100,50,2][i];
    const legs=Array.from({length:[3,10,1,1,1,12][i]},(_,j)=>{
      const f=samples[(i*4+j)%samples.length],voided=status==="VOID";
      const lost=status==="LOST"&&(i===2||j===1||j===6);
      const single=i===2||i===4;
      const [home_score,away_score]=voided?[null,null]:single?(lost?[4,0]:[1,2]):j%3===1?[0,2]:j%3===2?[2,2]:[2,0];
      const winner=["Home","Away","Draw"][j%3];
      return {match:f.home_team+" v "+f.away_team,game_id:f.id,home_score,away_score,
        starts_at:new Date(placed+(j+1)*3600000).toISOString(),status:voided?"CANCELLED":"FINISHED",
        result:voided?"VOID":lost?"LOSS":"WIN",key:single?"Over/Under 3.5":"1X2",
        name:single?"Under":lost?(winner==="Home"?"Away":"Home"):winner,
        odds:i===0?[1.27,1.21,1.36][j]:single?(lost?2:2.05):1.2+(j%4)*.09};
    });
    const bonus=i===0?.05:0;
    return {id:"DEMO-"+(952701-i),created_at:new Date(placed).toISOString(),status,stake,bonus,legs,
      payout:status==="VOID"?stake:status==="LOST"?0:+(legs.reduce((t,l)=>t*l.odds,stake)+bonus).toFixed(2)};
  });
  const hiddenTickets=new Set();
  let shownTickets=[];
  const sheet=document.getElementById("ticketDetails");
  const stamp=t=>new Date(t).toLocaleString("en-GB",{timeZone:"Africa/Accra",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});
  function legCard(l){
    const grade=l.result||"PENDING";
    const labels={WIN:"Won",LOSS:"Lost",VOID:"Void",HALF_WIN:"Half won",HALF_LOSS:"Half lost",PENDING:"Pending"};
    const h=l.home_score,a=l.away_score,final=l.status==="FINISHED"&&h!=null&&a!=null;
    let outcome=labels[grade]||grade;
    const pick=l.key.startsWith("Over/Under ")?l.name+" "+l.key.slice(11):l.name;
    if(final&&grade!=="VOID"){
      if(l.key==="1X2")outcome=h>a?"Home":h<a?"Away":"Draw";
      if(l.key.startsWith("Over/Under "))outcome=(h+a>Number(l.key.slice(11))?"Over ":"Under ")+l.key.slice(11);
      if(l.key==="BTTS")outcome=h&&a?"Yes":"No";
      if(l.key==="Correct Score")outcome=h+":"+a;
    }
    return `<article class="settledLeg grade-${esc(grade)}">
      <span class="legMark" aria-label="${esc(labels[grade]||grade)}">${grade==="WIN"?"✓":grade==="LOSS"?"×":grade==="VOID"?"↺":"·"}</span>
      <small>${l.game_id?"Game ID "+esc(l.game_id)+" · ":""}${esc(stamp(l.starts_at))}</small>
      <h4>${esc(l.match)}</h4>
      <div class="scoreLabel">${final?"FT score <b>"+esc(h)+" : "+esc(a)+"</b>":esc(l.status==="CANCELLED"?"Cancelled":clock(l))} · ${esc(labels[grade]||grade)}</div>
      <dl><dt>Pick</dt><dd>${esc(pick)} @${Number(l.odds).toFixed(2)}</dd>
      <dt>Market</dt><dd>${esc(l.key)}</dd><dt>Outcome</dt><dd>${esc(outcome)}</dd></dl></article>`;
  }
  function showTicket(t){
    const total=t.legs.reduce((v,l)=>v*Number(l.odds),1).toFixed(2);
    sheet.innerHTML=`<header><button data-back>‹ Back</button><strong>Ticket Details</strong><div><a href="support.html" aria-label="Support">?</a><a href="sports.html" aria-label="Home">⌂</a></div></header>
      <section class="ticketSummary"><div><small>Ticket ID · ${esc(t.id)}</small><small>${esc(stamp(t.created_at))}</small></div>
      <div>${t.legs.length===1?"Singles":"Multiple"}<strong>${title[t.status]||esc(t.status)}</strong></div>
      <div>${t.status==="VOID"?"Stake returned":"Total WINBCASINO return"}<strong class="${t.status==="LOST"?"":"credit"}">${ghs(t.payout)}</strong></div>
      <hr><div>Total stake <b>${ghs(t.stake)}</b></div><div>Total odds <b>${total}</b></div>
      ${t.bonus?`<div>Total bonus <b>${ghs(t.bonus)}</b></div>`:""}
      <div class="ticketActions">${t.status==="WIN"?'<button data-copy-win>Copy win summary</button>':""}<button data-remix>Preview remix</button></div>
      <small role="status">${preview?"DEMO · Sample ticket only":""}</small></section>
      ${t.legs.map(legCard).join("")}
      <details><summary>Bet details · 1 bet</summary>${t.legs.length} selection(s) · ${ghs(t.stake)} stake · ${total} odds</details>
      <a class="txLink" href="transactions.html">Check transaction history ›</a>
      <button data-hide>Hide ticket for this visit</button>`;
    sheet.onclick=async e=>{
      const b=e.target.closest("button");if(!b)return;
      if(b.hasAttribute("data-back"))sheet.close();
      if(b.hasAttribute("data-hide")){hiddenTickets.add(t.id);sheet.close();paint();}
      if(b.hasAttribute("data-copy-win")){
        const text=(preview?"DEMO · ":"")+"WINBCASINO · "+t.legs.length+" selections · Return "+ghs(t.payout);
        try{await navigator.clipboard.writeText(text);b.textContent="Copied";}catch{sheet.querySelector("[role=status]").textContent=text;}
      }
      if(b.hasAttribute("data-remix")){
        const slip=document.getElementById("demoSlip");
        slip.innerHTML=`<form method="dialog"><button aria-label="Close">×</button></form><h3>Remix preview</h3><p>Historical odds · No bet will be placed.</p>${t.legs.map(l=>`<label class="remixLine"><input type="checkbox" checked value="${Number(l.odds)}"> ${esc(l.match)} · ${esc(l.name)} @${Number(l.odds).toFixed(2)}</label>`).join("")}<strong></strong>`;
        slip.onchange=()=>{const lines=[...slip.querySelectorAll(":checked")];slip.querySelector("strong").textContent=lines.length+" picks · Odds "+(lines.length?lines.reduce((v,l)=>v*Number(l.value),1):0).toFixed(2);};
        slip.onchange();slip.showModal();
      }
    };
    sheet.showModal();sheet.scrollTop=0;
  }
  function recommendations(){
    return `<details class="recs" open><summary>★ Recommended Football Codes</summary>
      <small>Demo selections from upcoming matches</small>
      ${codes.map(({code,legs,total},i)=>`<article>
        <header><strong>${code}</strong><span>Folds <b>${legs.length}</b></span><span>Odds <b>${total}</b></span></header>
        ${legs.map(l=>`<div class="codeLeg"><b>${l.name} @${l.odds.toFixed(2)}</b> · 1X2
          <div>${esc(l.match)}<time>${esc(l.time)}</time></div></div>`).join("")}
        <footer><button data-copy="${i}">Copy code</button><button data-demo-slip="${i}">Add to demo betslip</button></footer>
      </article>`).join("")}</details>`;
  }
  function openList(rows){
    if(!rows.length)return `<div class="noTickets"><span aria-hidden="true"><svg aria-hidden="true" width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;pointer-events:none"><path d="M5 3h14v18l-4-2-3 2-3-2-4 2ZM9 8h6m-6 5h6"/></svg></span><strong>No open bets</strong>
      ${state.signed?"Your active tickets will appear here.":'<a href="register.html#login">Log in to see your tickets</a>'}</div>${state.demo?recommendations():""}`;
    const shown=rows.filter(s=>filter==="All"||(filter==="Cashout Available"&&(preview||s.cashout>0))||(filter==="Live Games"&&s.legs.some(live)));
    return `<div class="ticketFilters">${["All","Cashout Available","Live Games"].map(name=>`<button data-filter="${name}" class="${filter===name?"active":""}">${name}</button>`).join("")}</div>
      ${shown.map(s=>`<article class="activeTicket"><header>${s.practice?"<b>SIM</b>":""}<strong>${s.legs.length===1?"Singles":"Multiple"}</strong><span>${s.legs.some(live)?"● Live":"Upcoming"}</span></header>
        ${s.legs.map(l=>`<div class="ticketLeg">${esc(l.match)}<small>${esc(l.key)} · ${esc(l.name)} @${Number(l.odds).toFixed(2)} · ${esc(clock(l))} ${live(l)?esc(l.home_score)+"–"+esc(l.away_score):""}</small></div>`).join("")}
        <footer><div>Stake <b>${ghs(s.stake)}</b><br>Potential return <b>${ghs(s.potential)}</b></div>
        ${preview?"<strong>Demo cashout<br>GHS 1.00</strong>":s.cashout>0&&!s.practice?`<button class="cashout" data-cashout="${esc(s.id)}" data-amount="${s.cashout}">Cashout<br>${ghs(s.cashout)}</button>`:"<small>Cashout unavailable</small>"}</footer></article>`).join("")||'<p class="empty">No matching open bets.</p>'}`;
  }
  function historyList(rows){
    let last="";
    const shown=shownTickets=rows.filter(s=>!hiddenTickets.has(s.id)&&(!result||s.status===result)&&(!date||new Date(s.created_at).toISOString().slice(0,10)===date));
    return `<div class="ticketFilters"><span>Settled</span>
      <select aria-label="Bet result" id="betResult">${["","WIN","LOST","VOID"].map(k=>`<option value="${k}" ${result===k?"selected":""}>${title[k]||"Bet result"}</option>`).join("")}</select>
      <input aria-label="Date placed" type="date" value="${date}" id="betDate">
      <button aria-label="Reset filters" data-reset>↺</button></div>
      ${shown.map((s,index)=>{
        const day=new Date(s.created_at).toLocaleDateString("en-GB",{day:"2-digit",month:"short",timeZone:"Africa/Accra"});
        const stamp=last===day?"":day;last=day;
        return `<div class="historyRow"><time>${stamp}</time><article data-history="${index}" tabindex="0" role="button">
          <header class="result-${esc(s.status)}"><strong>${s.legs.length===1?"Singles":"Multiple"}</strong><strong>${title[s.status]||esc(s.status)} ›</strong></header>
          <div class="amount">Total stake (GHS)<b>${Number(s.stake).toFixed(2)}</b></div>
          <div class="amount">Total return<b class="${s.status==="LOST"?"zero":"paid"}">${Number(s.payout).toFixed(2)}</b></div>
          <div class="legNames">${s.legs.slice(0,3).map(l=>esc(l.match)).join("<br>")}${s.legs.length>3?`<br>+${s.legs.length-3} more`:""}</div></article></div>`;
      }).join("")||'<p class="empty">'+(state.signed||preview?"No matching settled bets.":'<a href="register.html#login">Log in to see your bet history</a>')+'</p>'}`;
  }
  function paint(){
    const {view,tickets,demo,error,simRows=[]}=state;
    if(!demo)preview=false;
    const open=view==="open";
    const active=preview?[{stake:1,potential:2.93,legs:[{...practice[1],match:practice[1].home_team+" vs "+practice[1].away_team,key:"1X2",name:"Home",odds:2.93}]}]:[...simRows,...tickets.open];
    const html=`<div class="ticketTop"><button data-return>‹ Sports</button>
      ${demo?`<button data-preview>${preview?"Exit preview":"Preview demo tickets"}</button>`:""}</div>
      <div class="ticketTabs"><button data-tab="open" class="${open?"active":""}">Open Bets${active.length?" ("+active.length+")":""}</button><button data-tab="history" class="${!open?"active":""}">Bet History</button></div>
      ${preview?'<div class="previewLabel">DEMO · Sample tickets only · No real stake or payout</div>':""}
      ${open&&!preview&&simRows.length?'<div class="previewLabel">SIM tickets use test credits only.</div>':""}
      ${error&&!preview&&!simRows.length?'<p class="empty">Could not load your tickets. Retrying…</p>':open?openList(active):historyList(preview?examples:tickets.history)}`;
    if(html===previous)return;
    previous=html;root.innerHTML=html;
  }
  root.onchange=e=>{
    if(e.target.id==="betResult")result=e.target.value;
    if(e.target.id==="betDate")date=e.target.value;
    paint();
  };
  root.onkeydown=e=>{if(e.target.matches("[data-history]")&&["Enter"," "].includes(e.key)){e.preventDefault();e.target.click();}};
  root.onclick=async e=>{
    const card=e.target.closest("[data-history]");
    if(card)return showTicket(shownTickets[Number(card.dataset.history)]);
    const b=e.target.closest("button");if(!b)return;
    const d=b.dataset;
    if("return" in d)return go("all");
    if(d.tab)return go(d.tab);
    if("preview" in d){preview=!preview;filter="All";date=result="";}
    if(d.filter)filter=d.filter;
    if("reset" in d)date=result="";
    if(d.copy!==undefined){
      try{await navigator.clipboard.writeText(codes[d.copy].code);b.textContent="Copied";}catch{b.textContent=codes[d.copy].code;}
      return;
    }
    if(d.demoSlip!==undefined){
      selected=codes[d.demoSlip];
      const sheet=document.getElementById("demoSlip");
      sheet.innerHTML=`<form method="dialog"><button aria-label="Close">×</button></form><h3>Demo betslip · ${selected.code}</h3>
        ${selected.legs.map(l=>`<p>${esc(l.match)}<br><b>${l.name} @${l.odds.toFixed(2)}</b></p>`).join("")}
        <strong>Total odds ${selected.total}</strong><p>Preview only. No money will be staked.</p>`;
      sheet.showModal();return;
    }
    paint();
  };
  return next=>{
    state=next;
    if(!next.visible){preview=false;filter="All";result=date=previous="";root.replaceChildren();return;}
    paint();
  };
}
