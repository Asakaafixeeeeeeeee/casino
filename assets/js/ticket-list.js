// List previews stay local and cannot reach the betting endpoint.
function ticketList({esc,ghs,live,clock,samples,practice,go}){
  const root=document.getElementById("ticketList");
  let preview=false,filter="All",result="",date="",selected=null,previous="",state;
  const title={WIN:"🏆 Won",LOST:"Lost",VOID:"Void"};
  const codes=["WB24GH","WB38FC","WB72PL"].map((code,i)=>{
    const legs=samples.slice(4*i,4*i+4).map((f,j)=>{
      const pick=[0,2,0,1][j];
      return {match:f.home_team+" vs "+f.away_team,name:["Home","Draw","Away"][pick],odds:+f.lines["1X2"][pick].toFixed(2),time:clock(f)};
    });
    return {code,legs,total:legs.reduce((v,l)=>v*l.odds,1).toFixed(2)};
  });
  const examples=["WIN","LOST","LOST","VOID","WIN"].map((status,i)=>({
    status,created_at:new Date(Date.now()-86400000*[1,1,3,3,5][i]).toISOString(),
    stake:[1,1,100,100,2][i],payout:[2.14,0,0,100,5.2][i],legs:codes[i%3].legs.slice(0,[3,2,1,1,2][i])
  }));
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
    if(!rows.length)return `<div class="noTickets"><span aria-hidden="true">⚽</span><strong>No open bets</strong>
      ${state.signed?"Your active tickets will appear here.":'<a href="register.html#login">Log in to see your tickets</a>'}</div>${state.demo?recommendations():""}`;
    const shown=rows.filter(s=>filter==="All"||(preview&&filter==="Cashout Available")||(filter==="Live Games"&&s.legs.some(live)));
    return `<div class="ticketFilters">${["All","Cashout Available","Live Games"].map(name=>`<button data-filter="${name}" class="${filter===name?"active":""}">${name}</button>`).join("")}</div>
      ${shown.map(s=>`<article class="activeTicket"><header><strong>${s.legs.length===1?"Singles":"Multiple"}</strong><span>${s.legs.some(live)?"● Live":"Upcoming"}</span></header>
        ${s.legs.map(l=>`<div class="ticketLeg">${esc(l.match)}<small>${esc(l.key)} · ${esc(l.name)} @${Number(l.odds).toFixed(2)} · ${esc(clock(l))} ${live(l)?esc(l.home_score)+"–"+esc(l.away_score):""}</small></div>`).join("")}
        <footer><div>Stake <b>${ghs(s.stake)}</b><br>Potential return <b>${ghs(s.potential)}</b></div>
        ${preview?"<strong>Demo cashout<br>GHS 1.00</strong>":"<small>Cashout unavailable</small>"}</footer></article>`).join("")||'<p class="empty">No matching open bets.</p>'}`;
  }
  function historyList(rows){
    let last="";
    const shown=rows.filter(s=>(!result||s.status===result)&&(!date||new Date(s.created_at).toISOString().slice(0,10)===date));
    return `<div class="ticketFilters"><span>Settled</span>
      <select aria-label="Bet result" id="betResult">${["","WIN","LOST","VOID"].map(k=>`<option value="${k}" ${result===k?"selected":""}>${title[k]||"Bet result"}</option>`).join("")}</select>
      <input aria-label="Date placed" type="date" value="${date}" id="betDate">
      <button aria-label="Reset filters" data-reset>↺</button></div>
      ${shown.map(s=>{
        const day=new Date(s.created_at).toLocaleDateString("en-GB",{day:"2-digit",month:"short",timeZone:"Africa/Accra"});
        const stamp=last===day?"":day;last=day;
        return `<div class="historyRow"><time>${stamp}</time><article>
          <header class="result-${esc(s.status)}"><strong>${s.legs.length===1?"Singles":"Multiple"}</strong><strong>${title[s.status]||esc(s.status)}</strong></header>
          <div class="amount">Total stake (GHS)<b>${Number(s.stake).toFixed(2)}</b></div>
          <div class="amount">Total return<b class="${s.status==="LOST"?"zero":"paid"}">${Number(s.payout).toFixed(2)}</b></div>
          <div class="legNames">${s.legs.map(l=>esc(l.match)).join("<br>")}</div></article></div>`;
      }).join("")||'<p class="empty">'+(state.signed||preview?"No matching settled bets.":'<a href="register.html#login">Log in to see your bet history</a>')+'</p>'}`;
  }
  function paint(){
    const {view,tickets,demo,error}=state;
    if(!demo)preview=false;
    const open=view==="open";
    const active=preview?[{stake:1,potential:2.93,legs:[{...practice[1],match:practice[1].home_team+" vs "+practice[1].away_team,key:"1X2",name:"Home",odds:2.93}]}]:tickets.open;
    const html=`<div class="ticketTop"><button data-return>‹ Sports</button>
      ${demo?`<button data-preview>${preview?"Exit preview":"Preview demo tickets"}</button>`:""}</div>
      <div class="ticketTabs"><button data-tab="open" class="${open?"active":""}">Open Bets${active.length?" ("+active.length+")":""}</button><button data-tab="history" class="${!open?"active":""}">Bet History</button></div>
      ${preview?'<div class="previewLabel">DEMO · Sample tickets only · No real stake or payout</div>':""}
      ${error&&!preview?'<p class="empty">Could not load your tickets. Retrying…</p>':open?openList(active):historyList(preview?examples:tickets.history)}`;
    if(html===previous)return;
    previous=html;root.innerHTML=html;
  }
  root.onchange=e=>{
    if(e.target.id==="betResult")result=e.target.value;
    if(e.target.id==="betDate")date=e.target.value;
    paint();
  };
  root.onclick=async e=>{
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
