window.sportsAdmin=async function(panel,d,api,escape,flash){
  const esc=x=>escape(String(x??""));
  const root=document.createElement("section");
  root.className="matchDesk";
  const providerCard=panel.firstElementChild;
  providerCard.after(root);
  const desk=document.createElement("details");
  desk.className="fixtureDesk";
  panel.prepend(desk);
  desk.innerHTML=`<summary><span style="display:inline-block;background:#ffcf50;color:#000;font:bold 17px/18px system-ui;padding:0 4px;border-radius:5px;text-align:center">~</span> Football - 200 games</summary>
    <div data-live></div><p>Ghana time. Editing a score switches off automatic goals for that match. Changing kickoff resets live controls.</p>
    <label>Find a team, league or date<input type="search" placeholder="Search fixtures"></label>
    <label>Choose fixture<select aria-label="Marked fixture"></select></label>
    <p class="fixtureName"></p>
    <form style="display:grid;gap:10px">
      <label>Home<input required maxlength="100" name="home"></label>
      <label>Away<input required maxlength="100" name="away"></label>
      <label>League<input required maxlength="100" name="league"></label>
      <label>Kickoff (GMT)<input type="datetime-local" required name="kickoff"></label>
      <button type="button" data-today>Move to today</button>
      <label class="publish"><input type="checkbox" name="published"> Show on Sports</label>
      <button type="submit">Save fixture</button><button type="button" data-restore>Restore original fixture</button>
    </form><p role="status"></p>`;
  const search=desk.querySelector("input"),picker=desk.querySelector("select"),markedEditor=desk.querySelector("form"),msg=desk.querySelector("p[role]");
  const fields=markedEditor.elements;
  let games=[];
  const pins=desk.querySelector("[data-live]");
  let writing=false,version=0;
  function drawLive(){
    const live=games.filter(g=>g.status==="LIVE");
    desk.querySelector("summary").innerHTML='<span style="display:inline-block;background:#ffcf50;color:#000;font:bold 17px/18px system-ui;padding:0 4px;border-radius:5px;text-align:center">~</span>'+" Football - "+live.length+" live / "+games.length+" games";

    const html=live.map(g=>`<section class="deskCard" data-number="${g.n}">
      <strong>${g.running?"LIVE":"PAUSED"} - ${Math.floor(g.seconds/60)}' - ${g.manual?"Manual score":"Automatic score"} ${g.published?"":"(hidden)"}</strong>
      <p>${esc(g.home_team)} <b>${g.home_score} - ${g.away_score}</b> ${esc(g.away_team)}</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
      <button type="button" data-op="home">Home +1</button><button type="button" data-op="undo-home" ${g.home_score?"":"disabled"}>Home -1</button>
      <button type="button" data-op="away">Away +1</button><button type="button" data-op="undo-away" ${g.away_score?"":"disabled"}>Away -1</button>
      <button type="button" data-op="${g.running?"pause":"resume"}">${g.running?"Pause":"Resume"}</button>
      ${g.manual?'<button type="button" data-op="automatic">Restore automatic score</button>':""}
      <button type="button" data-op="finish">End match</button><button type="button" data-op="edit">Edit fixture</button>
      </div></section>`).join("");
    if(pins.dataset.key!==html){pins.innerHTML=html;pins.dataset.key=html;}
    syncList();
  }
  pins.onclick=e=>{
    const button=e.target.closest("[data-op]");
    if(!button||writing)return;
    const action=button.dataset.op,n=Number(button.closest("[data-number]").dataset.number);
    if(action==="edit"){desk.open=true;search.value="";optionsForGames();picker.value=n;selectGame();picker.scrollIntoView({block:"center"});return;}
    if(action==="finish"&&!confirm("End this fictional match at the current score?"))return;
    if(action==="automatic"&&!confirm("Replace manual goals with the automatic score and timeline?"))return;
    void requestPractice({n,action});
  };
  async function pollLive(){
    if(writing||document.hidden||panel.hidden)return;
    const v=version;
    const res=await api("/football/practice");
    if(v!==version||!res.ok)return;
    games=res.data;
    if(!picker.options.length&&!search.value)optionsForGames();
    drawLive();
  }
  let polling=false;
  const watch=setInterval(async()=>{
    if(!desk.isConnected)return clearInterval(watch);
    if(polling)return;
    polling=true;
    try{await pollLive();}finally{polling=false;}
  },3000);
  desk.open=false;

  function selectGame(){
    const game=games.find(f=>f.n===Number(picker.value));
    desk.querySelector(".fixtureName").textContent=game?game.home_team+" vs "+game.away_team:search.value?"No fixtures found":"";
    markedEditor.hidden=!game;
    markedEditor.style.display=game?"grid":"none";
    if(!game)return;
    fields.home.value=game.home_team;
    fields.away.value=game.away_team;
    fields.league.value=game.league;
    fields.kickoff.value=game.starts_at.slice(0,16);
    fields.published.checked=game.published;
  }
  function optionsForGames(){
    picker.replaceChildren();
    for(const f of games){
      const label=[f.n,f.starts_at.slice(5,10),f.home_team+" vs "+f.away_team,f.league,f.published?"":"Hidden"].join(" ");
      if((label+" "+f.starts_at).toLowerCase().includes(search.value.trim().toLowerCase()))picker.add(new Option("#"+f.n+" / "+f.starts_at.slice(0,16).replace("T"," ")+" GMT",f.n));
    }
    selectGame();
  }
  async function requestPractice(body){
    if(writing)return;
    writing=true;version++;
    try{
    msg.textContent=body?"Saving...":"Loading...";
    const response=await api("/football/practice",body);
    if(!response.ok){if(body?.action)flash("error",response.data?.message||"Score update failed.");msg.textContent=response.data?.message||"Could not access marked fixtures.";return;}
    games=response.data;
    drawLive();
    if(body?.action){msg.textContent="Live match updated.";return;}
    search.value="";
    optionsForGames();
    if(body){picker.value=body.n;selectGame();current=games.find(g=>g.n===body.n)?.id;selectedByAdmin=true;syncList();}
    msg.textContent=body?"Fixture saved.":games.length+" games";
    }finally{writing=false;}
  }
  selectGame();
  desk.ontoggle=()=>{if(desk.open&&!picker.options.length&&!search.value)void requestPractice();};
  search.oninput=optionsForGames;
  picker.onchange=selectGame;
  desk.querySelector("[data-today]").onclick=()=>{fields.kickoff.value=new Date().toISOString().slice(0,10)+fields.kickoff.value.slice(10);};
  desk.querySelector("[data-restore]").onclick=()=>{if(confirm("Restore this fixture to its original schedule and publish it?"))void requestPractice({n:Number(picker.value),reset:true});};
  markedEditor.onsubmit=e=>{
    e.preventDefault();
    void requestPractice({n:Number(picker.value),home:fields.home.value,away:fields.away.value,league:fields.league.value,
      starts_at:fields.kickoff.value+":00Z",published:fields.published.checked});
  };

  // Keep replay inputs outside the form that publishes fixtures.
  const replay=document.createElement('details');
  replay.className='replayEditor';
  replay.innerHTML=`<summary>Scripted Match Replay (no betting)</summary>
    <p>Publish to Sports for everyone. Goals are scripted. No betting or payouts. Listings expire 24 hours after kickoff.</p>
    <button type="button" class="btn btn-sm">Use teams and kickoff from fixture</button>
    <form class="fb-admin-form">
      <label>Home<input name="home" maxlength="48" required></label>
      <label>Away<input name="away" maxlength="48" required></label>
      <label>Kickoff (local time)<input name="start" type="datetime-local" required></label>
      <label>Added minutes<input name="extra" type="number" min="0" max="60" value="4" required></label>
      <label>Half-time break (minutes)<input name="pause" type="number" min="0" max="60" value="15" required></label>
      <div style="grid-column:1/-1" class="replayGoals"></div>
      <button type="button">Add goal</button><button type="submit" class="btn btn-primary">Publish</button>
      <output role="status"></output><a hidden target="_blank" rel="noopener noreferrer">Open scripted replay</a>
      <button type="button" hidden>Copy replay link</button>
    </form><div class="publishedReplays"></div>`;
  const editor=replay.querySelector('form'), rows=editor.querySelector('.replayGoals');
  const link=editor.querySelector('a'), copy=editor.lastElementChild, message=editor.querySelector('output');
  function changed(){link.hidden=copy.hidden=true;message.textContent='';}
  function addGoal(minute='',side='home'){
    if(rows.children.length>=50)return;
    changed();
    const row=document.createElement('div');
    row.className='matchActions';
    row.innerHTML=`<label>Minute<input type="number" min="1" max="150" required></label>
      <label>Scoring team<select><option value="home">Home</option><option value="away">Away</option></select></label>
      <button type="button">Remove</button>`;
    row.querySelector('input').value=minute;
    row.querySelector('select').value=side;
    row.querySelector('button').onclick=()=>{row.remove();changed();};
    rows.append(row);
  }
  editor.addEventListener('input',changed);
  editor.querySelector('button').onclick=()=>addGoal();
  editor.onsubmit=async e=>{
    e.preventDefault();e.stopPropagation();changed();
    const fields=editor.elements;
    const home=fields.home.value.trim(),away=fields.away.value.trim();
    const extra=fields.extra.valueAsNumber, pause=fields.pause.valueAsNumber;
    const start=Date.parse(fields.start.value);
    if(!home||!away||home===away||!Number.isFinite(start))return message.textContent='Enter two different teams and a kickoff time.';
    const goals=Array.from(rows.children,row=>[row.querySelector('input').valueAsNumber,row.querySelector('select').value]);
    if(goals.some(([minute])=>minute>90+extra))return message.textContent='A goal is later than full time. Check added minutes.';
    goals.sort((a,b)=>a[0]-b[0]);
    if(busy)return;
    const payload={home,away,start,pause,extra,goals};
    const schedule=JSON.stringify(payload);
    busy=true;revision++;
    const publish=editor.querySelector('[type=submit]');
    publish.disabled=true;
    try{
      const res=await api(path,{action:'publish_replay',...payload});
      if(!res.ok)return message.textContent=res.data?.message||'Replay was not published.';
      store.replays.push({id:res.data.id,schedule:payload});
      showReplays();
    }catch{return message.textContent='Could not confirm publication. Refresh before retrying.';}
    finally{busy=false;publish.disabled=false;}
    link.href='replay.html#'+encodeURIComponent(schedule);
    link.hidden=copy.hidden=false;
    const h=goals.filter(g=>g[1]==='home').length;
    message.textContent=`Published on Sports. Final score: ${h} : ${goals.length-h}`;
    try{localStorage.setItem('football.replayDraft',schedule);}catch{}
  };
  function showReplays(){
    const host=replay.querySelector('.publishedReplays');
    host.replaceChildren();
    for(const {id,schedule:s} of store.replays){
      const row=document.createElement('div'),remove=document.createElement('button');
      row.className='matchActions';
      remove.type='button';remove.textContent='Remove from Sports';
      remove.onclick=async()=>{
        if(busy||!confirm('Remove this replay from the public Sports page?'))return;
        busy=true;revision++;
        try{
          const response=await api(path,{action:'remove_replay',id});
          if(!response.ok)return flash('error','Could not remove replay.');
          store.replays=store.replays.filter(r=>r.id!==id);
          row.remove();changed();message.textContent='Removed from Sports.';
        }finally{busy=false;}
      };
      row.append(`${s.home} v ${s.away} · ${new Date(s.start).toLocaleString()}`,remove);
      host.append(row);
    }
  }
  copy.onclick=async()=>{
    try{await navigator.clipboard.writeText(link.href);message.textContent='Replay link copied.';}
    catch{message.textContent='Open the replay and copy its address.';}
  };
  let saved;
  try{saved=JSON.parse(localStorage.getItem('football.replayDraft'));}catch{}
  if(saved&&Array.isArray(saved.goals)){
    for(const key of ['home','away','extra','pause'])editor.elements[key].value=saved[key];
    const date=new Date(saved.start);
    if(Number.isFinite(+date))editor.elements.start.value=new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
    saved.goals.slice(0,50).forEach(g=>addGoal(g[0],g[1]));
  }else{addGoal(20);addGoal(70,'away');addGoal(89);}
  replay.querySelector('button').onclick=()=>{
    const fixture=root.querySelector('form[data-action=create]').elements;
    if(!fixture.home.value.trim()||!fixture.away.value.trim()||!fixture.start.value){
      message.textContent='Enter both teams and kickoff in the fixture below first.';
      return;
    }
    changed();
    for(const key of ['home','away','start','extra'])editor.elements[key].value=fixture[key].value;
    editor.elements.pause.value=fixture.ht_minutes.value;
  };
  const coverage=d.provider?.coverage;
  if(coverage){
    const card=providerCard;
    const status=code=>code===200?"Connected":code===403?"Access denied":code?"HTTP "+code:"Unavailable";
    const observed=p=>p.http===200?((p.names||p.observed).join(", ")||"No records returned")+(p.more?" (first page)":""):status(p.http);
    const rows=[
      ["Fixture provider","Sportmonks V3"],["Fixtures",status(coverage.fixtures)],
      ["Live scores",status(coverage.liveScores)],["Leagues",observed(coverage.leagues)],
      ["Pre-match markets",observed(coverage.preMatch)],["In-play markets",observed(coverage.inPlay)]
    ];
    card.querySelector(".adm-mines-meta").innerHTML=rows.map(([label,value])=>
      '<div><b>'+label+'</b><span>'+esc(value)+'</span></div>').join("");
    card.querySelector(".adm-note").textContent="Markets reflect sampled provider records. An empty response does not establish plan exclusions. Sportmonks odds are not enabled for wagering.";
  }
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
  const EVENTS=[["GOAL","Goal"],["PENALTY","Penalty scored"],["PENALTY_MISSED","Penalty missed"],["OWN_GOAL","Own goal"],
    ["YELLOW_CARD","Yellow card"],["RED_CARD","Red card"],["FOUL","Foul"],["CORNER","Corner"],["VAR","VAR check"]];
  const ghs=n=>n==null?"—":"GHS "+Number(n).toLocaleString("en-GH",{minimumFractionDigits:2,maximumFractionDigits:2});
  const btn=(text,extra="")=>`<button class="btn btn-primary btn-sm" ${extra}>${text}</button>`;
  const field=(name,title,value="",type="text",attrs="required")=>`<label>${title}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
  const check=(n,title,v)=>`<label class="switchRow"><input role="switch" type="checkbox" name="${n}" ${v?"checked":""}> ${title}</label>`;
  const options=values=>values.map(v=>Array.isArray(v)?`<option value="${esc(v[0])}">${esc(v[1])}</option>`:`<option value="${esc(v)}">${esc(v)}</option>`).join("");
  const local=iso=>{const t=new Date(iso);return new Date(t-t.getTimezoneOffset()*60000).toISOString().slice(0,16);};
  const scores=m=>(m && m.status!=="SCHEDULED"?field("hs","Current home score",m?.home_score??0,"number",'required min="0" max="99"')+
    field("as","Current away score",m?.away_score??0,"number",'required min="0" max="99"'):"")+
    field("extra1","1st half added min",m?.extra1??2,"number",'required min="0" max="30"')+
    field("extra","2nd half added min",m?.extra??4,"number",'required min="0" max="60"')+
    field("ht_minutes","Half-time break (min)",m?.ht_minutes??15,"number",'required min="0" max="60"');
  const logos=()=>`<div class="logoGrid">${[["logo","Competition"],["home_logo","Home team"],["away_logo","Away team"]].map(([key,title])=>
    `<div><b>${title} logo</b><label class="uploadBox"><input name="${key}_file" type="file" accept="image/png,image/jpeg,image/webp">
    <svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" aria-hidden="true"><path d="M12 16V3m-6 6 6-6 6 6M3 15v6h18v-6"/></svg>
    <img hidden alt=""><span>Choose image</span></label><input name="${key}" type="url" aria-label="${title} logo URL" placeholder="Or paste image URL"></div>`).join("")}
    <small>PNG, JPG or WebP up to 512 KB. An uploaded file takes priority over a URL.</small></div>`;
  root.addEventListener("change",async e=>{
    const file=e.target.files?.[0],box=e.target.closest(".uploadBox");
    if(!box)return;
    const img=box.querySelector("img"),label=box.querySelector("span");
    img.hidden=true;label.textContent="Choose image";
    if(!file)return;
    try{img.src=await read(file);img.hidden=false;label.textContent=file.name;}
    catch(err){e.target.value="";flash("error",esc(err.message));}
  });
  const form=(action,html,confirmText="")=>`<form class="fb-admin-form" data-action="${action}" ${confirmText?`data-confirm="${esc(confirmText)}"`:""}>${html}</form>`;
  const quick=(action,text,confirmText="")=>form(action,btn(text),confirmText);
  function clock(m){
    if(m.status==="HALF_TIME")return "HT"+(m.ht_until?" · 2H in "+Math.max(0,Math.ceil((Date.parse(m.ht_until)-Date.now())/60000))+" min":"");
    if(m.status!=="LIVE")return m.status;
    const s=Number(m.seconds||0),min=Math.floor(s/60),cap=m.half===1?45:90;
    return (m.half===1?"1H ":"2H ")+(min>=cap?cap+"+"+(min-cap+1)+"'":String(min).padStart(2,"0")+":"+String(s%60).padStart(2,"0"))+(m.running?"":" paused");
  }
  let draft=false, busy=false, revision=0;
  root.addEventListener("input",e=>{if(e.target.closest("form"))draft=true;});
  const status=m=>m.status==="LIVE"&&!m.running?"PAUSED":m.status;
  const badge=m=>`<span class="fixtureState" data-state="${esc(status(m))}">${esc(status(m).replaceAll("_"," "))}</span>`;
  const kickoff=m=>esc(new Date(m.starts_at).toLocaleString("en-GB",{timeZone:"UTC",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}));
  const editing=()=>draft||busy||root.contains(document.activeElement)||root.querySelector("details[open]:not(.marketReview details)");
  function preview(lines){
    if(!lines?.length)return '<p>Market preview unavailable. Refresh before publishing.</p>';
    const groups=new Map();
    lines.forEach(({key,name,odds},i)=>{
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(`<label>${esc(name)}<input type="number" inputmode="decimal" required min="1.0001" max="99999.9999" step="0.0001" data-price="${i}" value="${Number(odds).toFixed(2)}"></label>`);
    });
    return `<section class="marketReview"><h4>Review ${groups.size} markets &middot; ${lines.length} selections</h4>
      <p>These are generated starting prices. Check or edit them before publishing. Correct Score sets prices only.</p>
      <button type="button" class="btn" data-fold>Collapse all</button>
      ${[...groups].map(([key,inputs])=>`<details open><summary>${esc(key)} (${inputs.length})</summary><div class="reviewGrid">${inputs.join("")}</div></details>`).join("")}
      </section>`;
  }
  let selectedByAdmin=false;
  function ordered(){
    const today=new Date().toISOString().slice(0,10);
    const rank=m=>{
      const active=m.status==="LIVE"||m.status==="HALF_TIME";
      if(m.marked&&m.published&&m.starts_at.slice(0,10)===today&&(active||m.status==="SCHEDULED"))return active?0:1;
      if(active)return 2;
      return m.status==="SCHEDULED"?3:4;
    };
    return [...store.matches,...games.map(g=>({...g,marked:true,home:g.home_team,away:g.away_team}))]
      .sort((a,b)=>rank(a)-rank(b)||(rank(a)===4?-1:1)*(Date.parse(a.starts_at)-Date.parse(b.starts_at)));
  }
  function syncList(){
    if(!store||!root.querySelector(".fixtureList"))return;
    const matches=ordered();
    const list=root.querySelector(".fixtureList");
    const before=current;
    if(!matches.some(m=>m.id===current)||(!selectedByAdmin&&!draft&&!busy&&games.find(g=>g.id===current)?.status!=="FINISHED"))current=matches[0]?.id;
    list.previousElementSibling.querySelector("b").textContent=matches.length;
    const markup=matches.map(m=>`<button type="button" data-fixture="${esc(m.id)}" aria-pressed="${m.id===current}">
      <span>${m.marked?"~ ":""}${esc(m.league)} &middot; ${kickoff(m)}${m.marked&&!m.published?" (hidden)":""}</span>${badge(m)}
      <strong>${esc(m.home)} v ${esc(m.away)}</strong><b>${m.status==="SCHEDULED"?"Edit":esc(m.home_score)+" : "+esc(m.away_score)}</b></button>`).join("");
    if(list.lastMarkup!==markup){
      const top=list.scrollTop;
      list.innerHTML=markup;
      list.lastMarkup=markup;
      list.scrollTop=top;
    }
    if(before!==current||games.some(g=>g.id===current))draw();
  }
  function showMarked(g,tools){
    const card=pins.querySelector('[data-number="'+g.n+'"]');
    const html=`<div class="deskBar"><h3>Match controls</h3>${badge(g)}</div>
      <div class="scorePanel"><small>~ ${esc(g.league)} &middot; ${kickoff(g)} GMT</small>
      <div><strong>${esc(g.home_team)}</strong><b>${g.status==="SCHEDULED"?"Pending":esc(g.home_score)+" : "+esc(g.away_score)}</b><strong>${esc(g.away_team)}</strong></div>
      <b>${g.status==="LIVE"?Math.floor(g.seconds/60)+" min &middot; ":""}${esc(status(g))}</b></div>
      <div data-number="${g.n}">${card?'<p>'+(g.manual?'Manual score':'Automatic score')+'</p>'+card.querySelector('div').outerHTML:'<button type="button" class="btn" data-op="edit">Edit fixture</button>'}</div>`;
    if(tools.lastMarked!==html){tools.innerHTML=html;tools.lastMarked=html;tools.querySelectorAll("[data-op]").forEach(b=>{b.className="btn";b.style.flex="1 1 42%";});}
    tools.onclick=pins.onclick;
  }
  async function load(background=false){
    const request=++revision;
    const response=await api(path);
    if(request!==revision||background&&editing())return;
    if(!response.ok)return flash("error","Could not load football controls.");
    const scroll=root.querySelector(".fixtureList")?.scrollTop||0;
    store=response.data;store.loaded=Date.now();draft=false;

    root.innerHTML=`<section class="deskCard"><div class="deskBar"><h3>Custom Match Builder</h3></div>
      ${form("wagering",check("enabled","Real-money wagering",d.settings.wagering_enabled)+btn("Save wagering"))}
      <details class="creator"><summary>Create pending match</summary>${form("create",
        '<h4>Fixture</h4>'+field("country","Country","Ghana")+field("league","Competition")+field("home","Home team")+field("away","Away team")+
        field("start","Kickoff (local time)","","datetime-local")+'<h4>Timing &middot; Kickoff starts at 0 : 0</h4>'+scores()+
        '<h4>Optional limits (GHS)</h4>'+field("max_stake","Max stake per bet","","number",'min="1" step="0.01"')+
        field("max_payout","Max payout per bet","","number",'min="1" step="0.01"')+
        '<h4>Logos</h4>'+logos()+check("generate","Include markets",true)+preview(store.preview)+btn("Publish match"))}</details></section>
      <section class="deskCard"><div class="deskBar"><h3>Matches</h3><b>${store.matches.length}</b></div>
      <div class="fixtureList"></div></section>
      <section class="deskCard" id="sportsTools"></section>`;
    syncList();
    root.querySelector(".fixtureList").scrollTop=scroll;
    root.querySelector(".fixtureList").onclick=e=>{
      const button=e.target.closest("[data-fixture]");if(!button)return;
      if(busy)return;
      selectedByAdmin=true;
      if(current!==button.dataset.fixture){
        if(draft&&!confirm("Switch matches and discard unsaved match edits?"))return;
        current=button.dataset.fixture;
        root.querySelectorAll("[data-fixture]").forEach(b=>b.setAttribute("aria-pressed",String(b===button)));
        draw();
      }
      root.querySelector("#sportsTools").scrollIntoView({block:"start"});
    };
    const creator=root.querySelector('form[data-action=create]');
    creator.before(replay);
    store.replays??=[];
    showReplays();
    editor.oninput=e=>e.stopPropagation();
    const review=creator.querySelector(".marketReview");
    if(review){
      const fold=review.querySelector("[data-fold]");
      fold.onclick=()=>{
        const expand=!review.querySelector("details[open]");
        review.querySelectorAll("details").forEach(el=>el.open=expand);
        fold.textContent=expand?"Collapse all":"Expand all";
      };
      creator.elements.generate.onchange=()=>{
        review.hidden=!creator.elements.generate.checked;
        review.querySelectorAll("input").forEach(input=>input.disabled=review.hidden);
      };
      review.addEventListener("invalid",e=>e.target.closest("details").open=true,true);
    }
    draw();
  }
  function exposureOf(lineId){return store.exposure.find(e=>e.line===lineId);}
  function draw(){
    const m=store.matches.find(f=>f.id===current);
    const tools=root.querySelector("#sportsTools");
    const marked=games.find(g=>g.id===current);
    if(marked)return showMarked(marked,tools);
    tools.onclick=null;tools.lastMarked="";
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
    tools.innerHTML=`<div class="deskBar"><h3>Match controls</h3>${badge(m)}</div>
      <div class="scorePanel"><small>${esc(m.league)} &middot; ${kickoff(m)}</small>
      <div><strong>${esc(m.home)}</strong><b>${m.status==="SCHEDULED"?"Pending":esc(m.home_score)+" : "+esc(m.away_score)}</b><strong>${esc(m.away)}</strong></div>
      <b id="sportsTimer">${esc(clock(m))}</b></div>
      <div class="exposure"><div>Open stakes<b>${ghs(staked)}</b></div><div>Largest payout per pick<b>${ghs(worst)}</b></div></div>
      ${custom&&open?`<div class="matchActions">
        ${m.status==="SCHEDULED"?quick("kickoff","Kick off now","Start this match now?"):""}
        ${m.status==="LIVE"&&m.running?quick("pause","Pause clock"):""}
        ${m.status==="LIVE"&&!m.running?quick("resume","Resume clock"):""}
        ${m.status==="LIVE"&&m.half===1?quick("halftime","Half time now"):""}
        ${m.status==="HALF_TIME"?quick("second_half","Start 2nd half now"):""}
        ${running?quick("end","Full time","End the match now and settle bets?"):""}
        ${quick("generate","Generate missing markets")}
      </div><details class="dangerZone"><summary>Refunds & deletion</summary><div class="matchActions">
        ${quick("postpone","Postpone & refund","Postpone this match? Every open bet on it is refunded.")}
        ${quick("cancel","Abandon & refund","Abandon this match? Every open bet on it is refunded.")}
        ${quick("delete","Delete","Delete this match? Matches with bets are abandoned and refunded instead.")}
      </div></details>`:""}
      ${custom&&running?`<h3>Live goals &amp; match events</h3>
        <div class="matchActions">
          ${form("event",`<input type="hidden" name="kind" value="GOAL"><input type="hidden" name="team" value="home">`+btn("+1 "+esc(m.home)+" Goal"))}
          ${form("event",`<input type="hidden" name="kind" value="GOAL"><input type="hidden" name="team" value="away">`+btn("+1 "+esc(m.away)+" Goal"))}
          ${quick("undo","Undo last event","Remove the last event (and its goal, if any)?")}
        </div>
        ${form("event",`<label>Event<select name="kind">${options(EVENTS)}</select></label><label>Team<select name="team"><option value="home">${esc(m.home)}</option><option value="away">${esc(m.away)}</option></select></label>`+
          field("minute","Minute (optional, default live clock)","","number",'min="1" max="150"')+
          field("player","Player (optional)","","text","")+btn("Add event"))}
        <p>${events.slice(-12).map(e=>`${esc(e.minute)}' ${esc(e.kind)} ${esc(e.team==="home"?m.home:m.away)} ${esc(e.player)}`).join(" · ")||"No events yet."}</p>`:""}
      ${custom&&open?'<details><summary>Score & timing</summary>'+form("score",scores(m)+btn("Update score & time"))+'</details>':""}
      ${custom&&m.status==="SCHEDULED"?form("reschedule",field("start","New kickoff","" ,"datetime-local")+btn("Change kickoff")):""}
      ${custom?`<details><summary>Copy / repeat this match</summary>${form("copy",field("start","First kickoff",local(m.starts_at),"datetime-local")+
        field("repeat","How many matches",1,"number",'min="1" max="52"')+field("every","Every (days)",7,"number",'min="0" max="30"')+btn("Create copies"))}</details>`:""}
      <details><summary>Logos & limits</summary>${form("logos",logos()+btn("Save logos"))}
        ${form("limits",field("max_stake","Max stake per bet (GHS)",m.max_stake??"","number",'min="1" step="0.01"')+field("max_payout","Max payout per bet (GHS)",m.max_payout??"","number",'min="1" step="0.01"')+btn("Save match limits"))}</details>
      <details class="marketsPanel"><summary>Markets & odds</summary><p>Pick a market or type a new name. Betting locks automatically: at 44:00 until half time, through half time, until 46:00 in the second half, for 15–20 s after a goal, penalty, red card or VAR, and from 88:00.</p>
      <button type="button" id="correctPriceEditor">Edit Correct Score odds</button><datalist id="catalog">${options(markets)}</datalist>
      <input list="catalog" aria-label="Market" id="sportsMarket" value="${esc(selected)}">
      <div id="sportsLines"></div></details>`;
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
        '<details><summary>Add selection</summary>'+form("line",lineFields())+'</details>'+mine.map(l=>{
          const x=exposureOf(l.id);
          return `<details class="lineCard"><summary><b>${esc(l.selection)}</b> @ ${esc(l.manual??l.odds)} · ${l.effective_visibility?"Visible":"Hidden"} · ${l.effective_lock?"Locked":"Open"} ${esc(l.result)}</summary><p>Exposure · ${x?`${x.bets} bets, staked ${ghs(x.staked)}, pays ${ghs(x.liability)}`:"no bets"}</p>`+
          (m.status==="FINISHED"&&!l.result?form("result",`<input type="hidden" name="line" value="${l.id}"><select name="result">${options(["WIN","LOSS","VOID","HALF_WIN","HALF_LOSS"])}</select>`+btn("Grade selection"),"Grade this selection and settle affected bets?"):
            l.result?"":form("line",lineFields(l))+
            form("limits",`<input type="hidden" name="line" value="${l.id}">`+field("max_stake","Max stake",l.max_stake??"","number",'min="1" step="0.01"')+field("max_payout","Max payout",l.max_payout??"","number",'min="1" step="0.01"')+btn("Save limits"))+
            form("remove_line",`<input type="hidden" name="line" value="${l.id}">`+btn("Remove selection"),"Remove this selection?"))+"</details>";
        }).join("");
    }
    tools.querySelector("#correctPriceEditor").onclick=()=>{
      market.value="Correct Score";refresh();
      tools.querySelector(".lineCard")?.scrollIntoView({block:"center"});
    };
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
    if(b.action==="create"&&b.generate){
      if(!store.preview?.length)return flash("error","Refresh to load the markets.");
      b.review=store.preview.map((line,i)=>({...line,odds:f.querySelector('[data-price="'+i+'"]').valueAsNumber}));
    }
    if(f.dataset.confirm&&!confirm(f.dataset.confirm))return;
    if(b.action==="wagering"&&b.enabled&&!confirm("Enable real-money bets for published football markets?"))return;
    if(busy)return;
    busy=true;revision++;
    const panels=[...root.querySelectorAll("details[open]:not(.marketReview details)")].map(x=>x.querySelector("summary").textContent);
    const submit=e.submitter||f.querySelector("button:not([type=button])");
    submit.disabled=true;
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
      if(["create","copy"].includes(b.action)){current=res.data.id;selectedByAdmin=true;}
      if(b.action==="wagering")d.settings.wagering_enabled=b.enabled;
      flash("ok","Football settings saved.");await load();
      if(["create","copy"].includes(b.action)){
        root.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:"center"});
      }else{
        for(const x of root.querySelectorAll("details"))if(panels.includes(x.querySelector("summary").textContent))x.open=true;
      }
    }catch(error){flash("error",esc(error.message));}
    finally{busy=false;if(f.isConnected)submit.disabled=false;}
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
    if(!editing()&&store&&Date.now()-store.loaded>15000)load(true);
  },5000);
  await Promise.all([load(),pollLive()]);
};
