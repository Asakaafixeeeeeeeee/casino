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
    "Correct Score":Array.from({length:49},(_,i)=>Math.floor(i/7)+"-"+i%7),
    "First goalscorer":[],"Anytime goalscorer":[],"Last goalscorer":[],"Player shots":[],"Player assists":[],
    "Player shots on target":[],"Player cards":[],"Player tackles":[],"Player fouls":[],
    "Odd/Even":["Odd","Even"],"First goal":["1","2","None"],"Next goal":["1","2","None"],
    "Clean sheet":["Home","Away"],"Half-time result":["1","X","2"],"Second half result":["1","X","2"],
    "To qualify":["1","2"],"Winning margin":[],"Win both halves":["1","2"],"Penalty awarded":["Yes","No"],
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
  const btn=text=>`<button class="btn btn-primary btn-sm">${text}</button>`;
  const field=(name,title,value="",type="text",attrs="required")=>`<label>${title}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
  const check=(n,title,v)=>`<label><input type="checkbox" name="${n}" ${v?"checked":""}> ${title}</label>`;
  const options=values=>values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");
  const scores=m=>field("hs","Home score",m?.home_score??0,"number",'required min="0" max="99"')+
    field("as","Away score",m?.away_score??0,"number",'required min="0" max="99"')+
    field("extra","Added minutes",m?.extra??0,"number",'required min="0" max="60"');
  const form=(action,html)=>`<form class="fb-admin-form" data-action="${action}">${html}</form>`;
  async function load(){
    const response=await api(path);
    if(!response.ok)return flash("error","Could not load football controls.");
    store=response.data;
    current=store.matches.some(m=>m.id===current)?current:store.matches[0]?.id;
    root.innerHTML=`<h3>Custom Match Builder</h3>
      ${form("wagering",check("enabled","Real-money wagering",d.settings.wagering_enabled)+btn("Save wagering"))}
      <details><summary>Create pending match</summary>${form("create",
        field("country","Country","Ghana")+field("league","Competition")+field("logo","League badge URL","","url","")+
        field("upload","Upload PNG, JPEG or WebP","","file",'accept="image/png,image/jpeg,image/webp"')+
        field("home","Home team")+field("away","Away team")+field("start","Kickoff (local time)","","datetime-local")+
        scores()+btn("Publish match"))}</details>
      <h3>Match controls</h3><select id="sportsFixture" style="width:100%">${store.matches.map(m=>
        `<option value="${m.id}" ${m.id===current?"selected":""}>${esc(m.league)} · ${esc(m.home)} v ${esc(m.away)} · ${esc(m.status)} · ${esc(new Date(m.starts_at).toLocaleString())}</option>`).join("")}</select>
      <div id="sportsTools"></div>`;
    root.querySelector("select").onchange=e=>{current=e.target.value;draw();};
    draw();
  }
  function draw(){
    const m=store.matches.find(f=>f.id===current);
    if(!m)return;
    const lines=store.lines.filter(l=>l.fixture_id===current);
    const markets=[...new Set([...lines.map(l=>l.market_key),...Object.keys(catalog)])];
    const lineFields=l=>field("selection","Selection",l?.selection,"text",l?"readonly":'required list="outcomes"')+
      field("price","Decimal odds",l?.manual??l?.odds??"","number",'required min="1.0001" step="0.0001"')+
      field("drift","Move every 15s",l?.drift??0,"number",'step="0.001" min="-1" max="1"')+
      check("visible","On",l?.visible??true)+check("locked","Lock",l?.locked)+
      (l?check("reset","Restore base odds",false):"")+btn(l?"Save price":"Add selection");
    const tools=root.querySelector("#sportsTools");
    tools.innerHTML=`<p>${esc(m.home)} ${esc(m.home_score)} – ${esc(m.away_score)} ${esc(m.away)} · ${esc(m.status)} <b id="sportsTimer"></b></p>
      ${m.source==="custom"&&!["CANCELLED","FINISHED"].includes(m.status)?form("score",scores(m)+btn("Update score & time")):""}
      <h3>Markets</h3><p>Choose a market or enter a new name. Add a price for each selection. Score updates pause betting for 15 seconds. Live markets close at minute 88.</p>
      <datalist id="catalog">${options(markets)}</datalist>
      <input list="catalog" aria-label="Market" id="sportsMarket" value="${esc(selected)}">
      <div id="sportsLines"></div>`;
    const market=tools.querySelector("#sportsMarket");
    function refresh(){
      selected=market.value.trim();
      const host=tools.querySelector("#sportsLines");
      host.innerHTML=`<datalist id="outcomes">${options(Object.hasOwn(catalog,selected)?catalog[selected]:[])}</datalist>`+
        [["global","Worldwide"],[m.league_id,"League"],[current,"Match"]].map(([scope,title])=>{
          const r=store.rules.find(r=>r.scope===scope&&r.market===selected);
          return form("market",`<input type="hidden" name="scope" value="${scope}">`+check("visible",title+" on",r?.visible??true)+check("locked","Lock",r?.locked)+btn("Apply"));
        }).join("")+form("line",lineFields())+lines.filter(l=>l.market_key===selected).map(l=>
          `<p>${esc(l.selection)} · ${l.effective_visibility?"Visible":"Hidden"} · ${l.effective_lock?"Locked":"Open"} ${esc(l.result)}</p>`+
          (m.status==="FINISHED"&&!l.result?form("result",`<input type="hidden" name="id" value="${l.id}"><select name="result">${options(["WIN","LOSS","VOID","HALF_WIN","HALF_LOSS"])}</select>`+btn("Grade selection")):l.result?"":form("line",lineFields(l)))).join("");
    }
    market.oninput=refresh;refresh();
  }
  root.onsubmit=async e=>{
    e.preventDefault();e.stopPropagation();
    const f=e.target,b={id:current,market:selected,action:f.dataset.action,...Object.fromEntries(new FormData(f))};
    for(const box of f.querySelectorAll("[type=checkbox]"))b[box.name]=box.checked;
    if(b.action==="wagering"&&b.enabled&&!confirm("Enable real-money bets for published football markets?"))return;
    if(b.action==="result"&&!confirm("Confirm this final selection grade and settle affected bets?"))return;
    f.querySelector("button").disabled=true;
    try{
      if(b.start)b.start=new Date(b.start).toISOString();
      if(b.upload?.size){
        if(b.upload.size>524288)throw Error("Upload a badge of 512 KB or less.");
        b.logo=await new Promise((resolve,reject)=>{
          const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error("Cannot read badge"));reader.readAsDataURL(b.upload);
        });
      }
      delete b.upload;
      const res=await api(path,b);
      if(!res.ok)throw Error(res.data?.message||"Changes were not saved.");
      if(b.action==="create")current=res.data.id;
      if(b.action==="wagering")d.settings.wagering_enabled=b.enabled;
      flash("ok","Football settings saved.");await load();
    }catch(error){flash("error",esc(error.message));}
    finally{f.querySelector("button").disabled=false;}
  };
  const timer=setInterval(()=>{
    if(!root.isConnected)return clearInterval(timer);
    const m=store?.matches.find(f=>f.id===current),target=root.querySelector("#sportsTimer");
    if(!m?.automatic||!target||!["LIVE","SCHEDULED"].includes(m.status))return;
    const t=Math.floor((Date.now()-Date.parse(m.starts_at))/1000);
    if(t>=0)target.textContent=t>=(90+m.extra)*60?"FT":(t>=5460?"90+"+(Math.floor(t/60)-90):String(Math.floor(t/60)).padStart(2,"0"))+":"+String(t%60).padStart(2,"0");
  },1000);
  await load();
};
