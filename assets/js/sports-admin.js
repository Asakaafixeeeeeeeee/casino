window.sportsAdmin=async function(panel,d,api,escape,flash){
  const esc=x=>escape(String(x??""));
  const root=document.createElement("section");
  root.className="adm-card";
  panel.firstElementChild.after(root);
  const path="/football/control";
  let current="",store,selected="1X2";
  const catalog={
    "1X2":["1","X","2"],"Double Chance":["1X","12","X2"],"Draw No Bet":["1","2"],BTTS:["Yes","No"],
    "HT/FT":["1/1","1/X","1/2","X/1","X/X","X/2","2/1","2/X","2/2"],
    "Correct Score":[...Array.from({length:25},(_,i)=>Math.floor(i/5)+"-"+i%5),"Other"],
    "First goalscorer":["No goalscorer"],"Anytime goalscorer":[],"Last goalscorer":["No goalscorer"],"Player shots":[],"Player assists":[],
    "Player shots on target":[],"Player cards":[],"Player tackles":[],"Player fouls":[],
    "Odd/Even":["Odd","Even"],"First goal":["1","2","None"],
    "Clean sheet":["Home","Away"],"Half-time result":["1","X","2"],"Second half result":["1","X","2"],
    "To qualify":["1","2"],"Winning margin":["1 by 1","1 by 2","1 by 3+","X","2 by 1","2 by 2","2 by 3+"],"Win both halves":["1","2"],"Penalty awarded":["Yes","No"],
    "Red card":["Yes","No"],"First corner":["1","2","None"],"Most corners":["1","X","2"]
  };
  for(let i=0.5;i<=15.5;i++){
    for(const type of ["Over/Under","Home goals","Away goals","First half goals","Second half goals","Corners","Cards","Shots","Offsides","Fouls"])
      catalog[type+" "+i]=["Over","Under"];
  }
  for(let i=-5;i<=5;i+=0.25){
    catalog["Asian Handicap "+i]=["1","2"];
    if(Number.isInteger(i))catalog["European Handicap "+i]=["1","X","2"];
  }
  const EVENTS=[["GOAL","⚽ Goal"],["PENALTY","⚽ Penalty scored"],["PENALTY_MISSED","❌ Penalty missed"],["OWN_GOAL","⚽ Own goal"],
    ["YELLOW_CARD","🟨 Yellow card"],["RED_CARD","🟥 Red card"],["FOUL","Foul"],["CORNER","⛳ Corner"],["VAR","📺 VAR check"]];
  const ghs=n=>n==null?"—":"GHS "+Number(n).toLocaleString("en-GH",{minimumFractionDigits:2,maximumFractionDigits:2});
  const btn=(text,extra="")=>`<button class="btn btn-primary btn-sm" ${extra}>${text}</button>`;
  const field=(name,title,value="",type="text",attrs="required")=>`<label>${title}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
  const check=(n,title,v)=>`<label><input type="checkbox" name="${n}" ${v?"checked":""}> ${title}</label>`;
  const options=values=>values.map(v=>Array.isArray(v)?`<option value="${esc(v[0])}">${esc(v[1])}</option>`:`<option value="${esc(v)}">${esc(v)}</option>`).join("");
  const local=iso=>{const t=new Date(iso);return new Date(t-t.getTimezoneOffset()*60000).toISOString().slice(0,16);};
  const scores=m=>field("hs","Home score",m?.home_score??0,"number",'required min="0" max="99"')+
    field("as","Away score",m?.away_score??0,"number",'required min="0" max="99"')+
    field("extra1","1st half added min",m?.extra1??2,"number",'required min="0" max="30"')+
    field("extra","2nd half added min",m?.extra??4,"number",'required min="0" max="60"')+
    field("ht_minutes","Half-time break (min)",m?.ht_minutes??15,"number",'required min="0" max="60"');
  const logos=()=>field("logo","League logo URL","","url","")+field("logo_file","…or upload league logo","","file",'accept="image/png,image/jpeg,image/webp"')+
    field("home_logo","Home logo URL","","url","")+field("home_logo_file","…or upload home logo","","file",'accept="image/png,image/jpeg,image/webp"')+
    field("away_logo","Away logo URL","","url","")+field("away_logo_file","…or upload away logo","","file",'accept="image/png,image/jpeg,image/webp"');
  const form=(action,html,confirmText="")=>`<form class="fb-admin-form" data-action="${action}" ${confirmText?`data-confirm="${esc(confirmText)}"`:""}>${html}</form>`;
  const quick=(action,text,confirmText="")=>form(action,btn(text),confirmText);
  function clock(m){
    if(m.status==="HALF_TIME")return "HT"+(m.ht_until?" · 2H in "+Math.max(0,Math.ceil((Date.parse(m.ht_until)-Date.now())/60000))+" min":"");
    if(m.status!=="LIVE")return m.status;
    const s=Number(m.seconds||0),min=Math.floor(s/60),cap=m.half===1?45:90;
    return (m.half===1?"1H ":"2H ")+(min>=cap?cap+"+"+(min-cap+1)+"'":String(min).padStart(2,"0")+":"+String(s%60).padStart(2,"0"))+(m.running?"":" ⏸ paused");
  }
  async function load(){
    const response=await api(path);
    if(!response.ok)return flash("error","Could not load football controls.");
    store=response.data;
    store.loaded=Date.now();
    current=store.matches.some(m=>m.id===current)?current:store.matches[0]?.id;
    root.innerHTML=`<h3>Custom Match Builder</h3>
      ${form("wagering",check("enabled","Real-money wagering",d.settings.wagering_enabled)+btn("Save wagering"))}
      <details><summary>Create pending match</summary>${form("create",
        field("country","Country","Ghana")+field("league","Competition")+field("home","Home team")+field("away","Away team")+
        field("start","Kickoff (local time)","","datetime-local")+scores()+
        field("max_stake","Max stake per bet (GHS, optional)","","number",'min="1" step="0.01"')+
        field("max_payout","Max payout per bet (GHS, optional)","","number",'min="1" step="0.01"')+
        logos()+check("generate","Generate all markets with random odds",true)+btn("Publish match"))}</details>
      <h3>Match controls</h3><select id="sportsFixture" style="width:100%">${store.matches.map(m=>
        `<option value="${m.id}" ${m.id===current?"selected":""}>${esc(m.league)} · ${esc(m.home)} v ${esc(m.away)} · ${esc(m.status)} · ${esc(new Date(m.starts_at).toLocaleString())}</option>`).join("")}</select>
      <div id="sportsTools"></div>`;
    root.querySelector("select").onchange=e=>{current=e.target.value;draw();};
    draw();
  }
  function exposureOf(lineId){return store.exposure.find(e=>e.line===lineId);}
  function draw(){
    const m=store.matches.find(f=>f.id===current);
    const tools=root.querySelector("#sportsTools");
    if(!m){tools.innerHTML="<p>No matches yet.</p>";return;}
    const lines=store.lines.filter(l=>l.fixture_id===current);
    const events=store.events.filter(e=>e.fixture_id===current);
    const markets=[...new Set([...lines.map(l=>l.market_key),...Object.keys(catalog)])];
    const custom=m.source==="custom", running=["LIVE","HALF_TIME"].includes(m.status), open=!["FINISHED","CANCELLED","POSTPONED"].includes(m.status);
    const staked=lines.reduce((s,l)=>s+Number(exposureOf(l.id)?.staked||0),0);
    const worst=Math.max(0,...lines.map(l=>Number(exposureOf(l.id)?.liability||0)));
    const lineFields=l=>field("selection","Selection",l?.selection,"text",l?"readonly":'required list="outcomes"')+
      field("price","Decimal odds",l?.manual??l?.odds??"","number",'required min="1.0001" step="0.0001"')+
      field("drift","Move every 15s",l?.drift??0,"number",'step="0.001" min="-1" max="1"')+
      check("visible","On",l?.visible??true)+check("locked","Lock",l?.locked)+
      (l?check("reset","Restore base odds",false):"")+btn(l?"Save price":"Add selection");
    tools.innerHTML=`<p><b>${esc(m.home)} ${esc(m.home_score)} – ${esc(m.away_score)} ${esc(m.away)}</b> · <b id="sportsTimer">${esc(clock(m))}</b></p>
      <p>Open stakes on this match: <b>${ghs(staked)}</b> · Largest potential payout on one selection: <b>${ghs(worst)}</b></p>
      ${custom&&open?`<div class="fb-admin-row" style="display:flex;flex-wrap:wrap;gap:6px">
        ${m.status==="SCHEDULED"?quick("kickoff","▶ Kick off now","Start this match now?"):""}
        ${m.status==="LIVE"&&m.running?quick("pause","⏸ Pause clock"):""}
        ${m.status==="LIVE"&&!m.running?quick("resume","▶ Resume clock"):""}
        ${m.status==="LIVE"&&m.half===1?quick("halftime","Half time now"):""}
        ${m.status==="HALF_TIME"?quick("second_half","▶ Start 2nd half now"):""}
        ${running?quick("end","🏁 Full time","End the match now and settle bets?"):""}
        ${quick("postpone","Postpone & refund","Postpone this match? Every open bet on it is refunded.")}
        ${quick("cancel","Abandon & refund","Abandon this match? Every open bet on it is refunded.")}
        ${quick("delete","🗑 Delete","Delete this match? Matches with bets are abandoned and refunded instead.")}
        ${quick("generate","Generate missing markets")}
      </div>`:""}
      ${custom&&running?`<h3>Match events</h3>${form("event",`<select name="kind">${options(EVENTS)}</select><select name="team"><option value="home">${esc(m.home)}</option><option value="away">${esc(m.away)}</option></select>`+
        field("player","Player (optional)","","text","")+btn("Add event"))}${quick("undo","↶ Undo last event","Remove the last event (and its goal, if any)?")}
        <p>${events.slice(-12).map(e=>`${esc(e.minute)}' ${esc(e.kind)} ${esc(e.team==="home"?m.home:m.away)} ${esc(e.player)}`).join(" · ")||"No events yet."}</p>`:""}
      ${custom&&open?form("score",scores(m)+btn("Update score & time")):""}
      ${custom&&m.status==="SCHEDULED"?form("reschedule",field("start","New kickoff","" ,"datetime-local")+btn("Change kickoff")):""}
      ${custom?`<details><summary>Copy / repeat this match</summary>${form("copy",field("start","First kickoff",local(m.starts_at),"datetime-local")+
        field("repeat","How many matches",1,"number",'min="1" max="52"')+field("every","Every (days)",7,"number",'min="0" max="30"')+btn("Create copies"))}</details>`:""}
      <details><summary>Logos & limits</summary>${form("logos",logos()+btn("Save logos"))}
        ${form("limits",field("max_stake","Max stake per bet (GHS)",m.max_stake??"","number",'min="1" step="0.01"')+field("max_payout","Max payout per bet (GHS)",m.max_payout??"","number",'min="1" step="0.01"')+btn("Save match limits"))}</details>
      <h3>Markets</h3><p>Pick a market or type a new name. Betting locks automatically: at 44:00 until half time, through half time, until 46:00 in the second half, for 15–20 s after a goal, penalty, red card or VAR, and from 88:00.</p>
      <datalist id="catalog">${options(markets)}</datalist>
      <input list="catalog" aria-label="Market" id="sportsMarket" value="${esc(selected)}">
      <div id="sportsLines"></div>`;
    const market=tools.querySelector("#sportsMarket");
    function refresh(){
      selected=market.value.trim();
      const host=tools.querySelector("#sportsLines");
      const mine=lines.filter(l=>l.market_key===selected);
      host.innerHTML=`<datalist id="outcomes">${options(Object.hasOwn(catalog,selected)?catalog[selected]:[])}</datalist>`+
        [["global","Worldwide"],[m.league_id,"League"],[current,"Match"]].map(([scope,title])=>{
          const r=store.rules.find(r=>r.scope===scope&&r.market===selected);
          return form("market",`<input type="hidden" name="scope" value="${scope}">`+check("visible",title+" on",r?.visible??true)+check("locked","Lock",r?.locked)+btn("Apply"));
        }).join("")+
        (m.status==="FINISHED"&&mine.some(l=>!l.result)?form("winner",`<select name="selection">${options(mine.map(l=>l.selection))}</select>`+btn("Grade market: this selection won"),"Grade this whole market and settle bets?"):"")+
        form("line",lineFields())+mine.map(l=>{
          const x=exposureOf(l.id);
          return `<p><b>${esc(l.selection)}</b> @ ${esc(l.manual??l.odds)} · ${l.effective_visibility?"Visible":"Hidden"} · ${l.effective_lock?"Locked":"Open"} ${esc(l.result)}
            · ${x?`${x.bets} bets, staked ${ghs(x.staked)}, pays ${ghs(x.liability)}`:"no bets"}</p>`+
          (m.status==="FINISHED"&&!l.result?form("result",`<input type="hidden" name="line" value="${l.id}"><select name="result">${options(["WIN","LOSS","VOID","HALF_WIN","HALF_LOSS"])}</select>`+btn("Grade selection"),"Grade this selection and settle affected bets?"):
            l.result?"":form("line",lineFields(l))+
            form("limits",`<input type="hidden" name="line" value="${l.id}">`+field("max_stake","Max stake",l.max_stake??"","number",'min="1" step="0.01"')+field("max_payout","Max payout",l.max_payout??"","number",'min="1" step="0.01"')+btn("Save limits"))+
            form("remove_line",`<input type="hidden" name="line" value="${l.id}">`+btn("Remove selection"),"Remove this selection?"));
        }).join("");
    }
    market.oninput=refresh;refresh();
  }
  const read=file=>new Promise((resolve,reject)=>{
    if(file.size>524288)return reject(Error("Upload a logo of 512 KB or less."));
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error("Cannot read logo"));reader.readAsDataURL(file);
  });
  root.onsubmit=async e=>{
    e.preventDefault();e.stopPropagation();
    const f=e.target,b={id:current,market:selected,action:f.dataset.action,...Object.fromEntries(new FormData(f))};
    for(const box of f.querySelectorAll("[type=checkbox]"))b[box.name]=box.checked;
    if(f.dataset.confirm&&!confirm(f.dataset.confirm))return;
    if(b.action==="wagering"&&b.enabled&&!confirm("Enable real-money bets for published football markets?"))return;
    f.querySelector("button").disabled=true;
    try{
      if(b.start)b.start=new Date(b.start).toISOString();
      for(const k of ["logo","home_logo","away_logo"]){
        const file=b[k+"_file"];
        if(file?.size)b[k]=await read(file);
        delete b[k+"_file"];
      }
      for(const k of Object.keys(b))if(b[k]===""&&!["max_stake","max_payout"].includes(k))delete b[k];
      const res=await api(path,b);
      if(!res.ok)throw Error(res.data?.message||"Changes were not saved.");
      if(["create","copy"].includes(b.action))current=res.data.id;
      if(b.action==="wagering")d.settings.wagering_enabled=b.enabled;
      flash("ok","Football settings saved.");await load();
    }catch(error){flash("error",esc(error.message));}
    finally{if(f.isConnected)f.querySelector("button").disabled=false;}
  };
  const timer=setInterval(()=>{
    if(!root.isConnected)return clearInterval(timer);
    const m=store?.matches.find(f=>f.id===current),target=root.querySelector("#sportsTimer");
    if(!m||!target)return;
    if(m.status==="LIVE"&&m.running){
      const cap=m.half===1?(45+m.extra1)*60:(90+m.extra)*60;
      m.seconds=Math.min(cap,Number(m.seconds)+1);
    }
    target.textContent=clock(m);
  },1000);
  const reload=setInterval(()=>{
    if(!root.isConnected)return clearInterval(reload);
    if(!root.contains(document.activeElement)&&store&&Date.now()-store.loaded>15000)load();
  },5000);
  await load();
};
