// Local practice slips are intentionally separate from account picks and checkout.
function simulationSlip({esc,go}){
  const $=id=>document.getElementById(id),sheet=$("simSheet"),stake=$("simAmount");
  const picks=new Map(),store="winb.practice.tickets.1";
  let fixtures=[],mode="Multiple",accepted=[],available=false;
  try{const rows=JSON.parse(sessionStorage.getItem(store)||"[]");if(Array.isArray(rows))accepted=rows;}catch{}
  const fixed=v=>Number(v).toFixed(2);
  const groups=()=>{
    const all=[...picks.values()];
    if(mode==="Singles")return all.map(x=>[x]);
    if(mode==="System")return all.flatMap((x,i)=>all.slice(i+1).map(y=>[x,y]));
    return all.length?[all]:[];
  };
  const product=legs=>legs.reduce((v,l)=>v*l.odds,1);
  const combo=()=>groups().reduce((v,g)=>v+product(g),0);
  const same=(a,b)=>a&&a.key===b.key&&a.name===b.name;
  function canonical(key,name){
    if(key==="1X2")name=({"1":"Home",X:"Draw","2":"Away"})[name]||name;
    if(key==="Both Teams to Score")key="BTTS";
    if(key==="DC")key="Double Chance";
    if(key==="Double Chance")name=({"Home or Draw":"1X","Home or Away":"12","Draw or Away":"X2"})[name]||name;
    if(key==="O/U 2.5")key="Over/Under 2.5";
    return {key,name};
  }
  function attr(f,key,name,value){
    const p=canonical(key,name);
    return `data-sim="${esc(f.id)}" data-market-id="${esc(p.key)}" data-choice="${esc(p.name)}" data-price="${fixed(value)}" aria-pressed="${!!same(picks.get(f.id),p)}"`;
  }
  function quote(p){
    const f=fixtures.find(x=>x.id===p.fixture);
    if(!f||f.status==="FINISHED"||f.status==="CANCELLED")return null;
    if(f.demo)return p.odds;
    if(f.paused)return null;
    if(f.source!=="simulation"&&p.key==="Correct Score"&&p.name==="Other")return f.other>.999999?null:+fixed(Math.min(999,.95/f.other));
    const m=f.markets.find(x=>x.key===p.key&&x.name===p.name);
    return !m||m.locked?null:+fixed(m.odds);
  }
  function status(){
    const list=[...picks.values()],sets=groups(),amount=Number(stake.value);
    const locked=list.some(p=>quote(p)==null);
    const changed=list.some(p=>quote(p)!==p.odds);
    const total=amount*sets.length;
    const ok=available&&sets.length&&amount>0&&stake.validity.valid&&total<=10000&&Number.isFinite(combo()*amount);
    $("simTotal").textContent=fixed(total||0);
    $("simOdds").textContent=fixed(combo());
    $("simWin").textContent=fixed(combo()*amount||0);
    $("simSubmit").disabled=locked||!ok;
    $( "simPay" ).textContent=locked||changed?"":"About to pay "+fixed(total||0)+" SIM";
    $("simLabel").textContent=locked?"Market locked":changed?"Accept new odds":"Place Bet";
    $("simHint").textContent=locked?"Wait for the market to reopen or remove the pick.":changed?"Prices changed. Accept to review before placing.":total>10000?"Maximum 10,000 demo credits.":sets.length+" bet"+(sets.length===1?"":"s")+" · Test credits only";
    for(const p of list){
      const el=$("simPrice-"+p.fixture),price=quote(p);
      if(el)el.textContent=price==null?"Locked":price!==p.odds?fixed(p.odds)+" → "+fixed(price):fixed(price);
    }
  }
  function draw(){
    if(picks.size<2)mode="Multiple";
    if(picks.size<3&&mode==="System")mode="Multiple";
    document.querySelectorAll("[data-sim]").forEach(b=>b.setAttribute("aria-pressed",String(!!same(picks.get(b.dataset.sim),{key:b.dataset.marketId,name:b.dataset.choice}))));
    const count=picks.size;
    $("inlineSlip").querySelector(".count").textContent=count;
    document.body.classList.toggle("hasSim",!!count);
    document.querySelectorAll(".simLauncher").forEach(b=>{
      b.hidden=!count;
      if(count)b.innerHTML=`<span>${count}</span><strong>${fixed(combo())}</strong><small>SIM</small>`;
    });
    $("desktopSim").hidden=!count;
    $("desktopSim").innerHTML="<strong>SIM betslip ("+count+")</strong>"+[...picks.values()].map(p=>"<span>"+esc(p.match)+"<br><b>"+esc(p.name)+" @"+fixed(p.odds)+"</b></span>").join("")+"<strong>Review slip &middot; "+fixed(combo())+" &rsaquo;</strong>";
    if(!count){if(!$("simRemember").checked)stake.value="1";if(sheet.open)sheet.close();return;}
    $("simLegs").innerHTML=[...picks.values()].map(p=>`<article><button type="button" data-drop="${esc(p.fixture)}" aria-label="Remove selection">×</button><div><b>${esc(p.name)}</b><br>${esc(p.match)}<small>${esc(p.key)}</small></div><b id="simPrice-${esc(p.fixture)}">${fixed(p.odds)}</b></article>`).join("");
    $("simCount").textContent=count;
    $("simExtras").innerHTML=fixtures.filter(f=>f.demo&&f.lines?.["1X2"]&&!picks.has(f.id)).slice(0,3).map(f=>{
      const price=f.lines["1X2"][0];
      return '<button '+attr(f,"1X2","Home",price)+'>'+esc(f.home_team)+' vs '+esc(f.away_team)+' &middot; Home @'+fixed(price)+'</button>';
    }).join("")||"No more practice matches";

    $("simModes").querySelectorAll("button").forEach(b=>{
      b.disabled=b.dataset.mode==="System"&&count<3||b.dataset.mode==="Multiple"&&count<2;
      b.setAttribute("aria-pressed",String(b.dataset.mode===(count===1?"Singles":mode)));
    });
    $("simUnit").textContent=mode==="System"?"Stake per double":mode==="Singles"?"Stake per single":"Total Stake";
    $("simOddsLabel").textContent=groups().length>1?"Sum of odds":"Total Odds";
    status();
  }
  function open(){
    if(!picks.size)return;
    draw();if(!sheet.open)sheet.showModal();
  }
  function mini(){
    const box=$("pendingDetails");
    if(!box.open)return;
    let bar=box.querySelector(".simMini");
    if(!bar){
      bar=document.createElement("button");bar.type="button";bar.className="simMini";box.append(bar);
    }
    bar.hidden=!picks.size;
    const p=[...picks.values()].at(-1);
    if(p)bar.innerHTML=`<span>${esc(p.name)} · ${esc(p.key)}<small>${esc(p.match)}</small></span><b>${picks.size} SIM · ${fixed(combo())} ⌃</b>`;
  }
  document.addEventListener("click",e=>{
    const b=e.target.closest("[data-sim],.simLauncher,.simMini,#desktopSim,#inlineSlip,#showSlip");
    if(!b)return;
    if(!b.dataset.sim&&!picks.size)return;
    e.stopPropagation();e.preventDefault();
    if(!b.dataset.sim)return open();
    const f=fixtures.find(x=>x.id===b.dataset.sim);
    if(!f||!available)return;
    const p={fixture:f.id,match:f.home_team+" vs "+f.away_team,key:b.dataset.marketId,name:b.dataset.choice,odds:+b.dataset.price};
    if(same(picks.get(f.id),p))picks.delete(f.id);
    else if(quote(p)!=null&&Number.isFinite(p.odds)&&p.odds>1)picks.set(f.id,p);
    draw();mini();
  },true);
  let pin=[];
  sheet.onclick=e=>{
    const b=e.target.closest("button");if(!b)return;
    if(b.id==="simClose")return sheet.close();
    if(b.id==="simSettings"){
      $("simPrefs").hidden=!$("simPrefs").hidden;
      return;
    }
    if(b.id==="simBook"){
      pin=[...picks.values()].map(p=>({...p}));
      $("simPins").textContent="My Pins (1)";
      $("simHint").textContent="SIM slip saved in My Pins until reload";
      return;
    }
    if(b.id==="simPins"){
      if(!pin.length){$("simHint").textContent="Use Book Bet to pin a SIM slip";return;}
      for(const p of pin)if(quote(p)!=null)picks.set(p.fixture,{...p});
    }
    if(b.dataset.drop)picks.delete(b.dataset.drop);
    if(b.id==="simClear")picks.clear();
    if(b.dataset.mode)mode=b.dataset.mode;
    if(b.id==="simSubmit"){
      status();if(b.disabled)return;
      if([...picks.values()].some(p=>quote(p)!==p.odds)){
        for(const p of picks.values())p.odds=quote(p);
        draw();mini();return;
      }
      const amount=Number(stake.value);
      const orders=groups().map(legs=>({practice:true,stake:amount,potential:+fixed(amount*product(legs)),legs}));
      accepted=[...orders,...accepted].slice(0,100);
      try{sessionStorage.setItem(store,JSON.stringify(accepted));}catch{}
      picks.clear();draw();mini();
      if($("pendingDetails").open)$("pendingDetails").close();
      go("open");return;
    }
    draw();mini();
  };
  stake.oninput=status;
  return {attr,mini,update(feed,enabled){
    available=enabled;
    fixtures=enabled?feed.filter(f=>f.demo||f.simulated):[];
    if(!enabled&&picks.size){picks.clear();draw();mini();}
    if(sheet.open)status();
    if(picks.size&&!sheet.open)mini();
  },tickets(){
    if(!available)return [];
    return accepted.map(t=>({...t,legs:t.legs.map(p=>{
      const f=fixtures.find(x=>x.id===p.fixture);
      return {...p,status:f?.status||"SCHEDULED",seconds:f?.seconds,starts_at:f?.starts_at,home_score:f?.home_score,away_score:f?.away_score};
    })}));
  },count:()=>picks.size};
}
