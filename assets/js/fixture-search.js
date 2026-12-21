function fixtureSearch({esc,live,clock,odds,sim,details}){
  const $=id=>document.getElementById(id);
  const box=$("fixtureSearch"),input=$("fixtureQuery"),results=$("fixtureResults");
  const storage="winb.matchSearch.v1";
  const clean=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
  let recent=[],rows=[],limit=5,tab="All",ready=false;
  try{
    const saved=JSON.parse(localStorage.getItem(storage));
    if(Array.isArray(saved))recent=saved.filter(s=>typeof s==="string").slice(0,6);
  }catch{}
  function persist(){try{localStorage.setItem(storage,JSON.stringify(recent));}catch{}}
  function remember(){
    const q=input.value.trim();
    if(!clean(q))return;
    recent=[q,...recent.filter(x=>clean(x)!==clean(q))].slice(0,6);persist();
  }
  function rank(f,q){
    const fields=[f.home_team,f.away_team,f.league,f.country,f.id,"Football"].map(clean);
    const words=fields.join(" ").split(" ");
    if(fields.includes(q))return 0;
    if(fields.slice(0,2).some(s=>s.startsWith(q)))return 1;
    if(words.some(w=>w.startsWith(q)))return 2;
    if(fields.some(s=>s.includes(q)))return 3;
    if(q.split(" ").every(part=>words.some(w=>w.includes(part))))return 4;
    // Match a missing, extra or mistyped letter in a team prefix.
    if(q.length>=4&&!q.includes(" ")&&words.some(w=>{
      if(w.length<q.length-1)return false;
      let i=0;while(i<q.length&&w[i]===q[i])i++;
      return w.slice(i+1).startsWith(q.slice(i+1))||w.slice(i).startsWith(q.slice(i+1))||w.slice(i+1).startsWith(q.slice(i));
    }))return 5;
    return Infinity;
  }
  function card(f){
    const demo=f.demo||f.simulated;
    const prices=f.demo?`<div class="prices">${f.lines["1X2"].map((v,i)=>`<button class="odd" ${sim.attr(f,"1X2",["Home","Draw","Away"][i],v)}>${v.toFixed(2)}</button>`).join("")}</div>`:odds(f,"1X2");
    return `<article class="foundGame" data-details="${esc(f.id)}">
      <small>${demo?"<b>SIM</b> ":""}${esc(clock(f))} · ${esc([f.country,f.league].filter(Boolean).join(" – "))} · ID ${esc(f.id)}</small>
      <button class="foundTeams">${["home","away"].map(side=>`<span>${esc(f[side+"_team"])}<b>${live(f)?esc(f[side+"_score"]):""}</b></span>`).join("")}</button>
      ${prices}</article>`;
  }
  function draw(){
    if(!box.open)return;
    const q=clean(input.value);
    if(!q){
      const counts=new Map();
      for(const f of rows){
        const name=[f.country,f.league].filter(Boolean).join(" ");
        if(name)counts.set(name,(counts.get(name)||0)+1);
      }
      const trending=[...counts].sort((a,b)=>b[1]-a[1]).slice(0,5);
      results.innerHTML=`<div class="searchHeading"><h3>Recent searches</h3>${recent.length?'<button data-clear>Clear all</button>':""}</div>
        ${recent.map((s,i)=>`<div class="recentQuery"><button data-term="${esc(s)}"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;pointer-events:none"><path d="M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0"/></svg>${esc(s)}</button><button data-forget="${i}" aria-label="Remove ${esc(s)}">×</button></div>`).join("")||"<p>Search for a team, league or match ID.</p>"}
        <h3>Trending searches</h3><div class="trending">${trending.map(([name])=>`<button data-term="${esc(name)}"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;pointer-events:none"><path d="M2 17l7-7 4 4 8-9m-6 0h6v6"/></svg> ${esc(name)}</button>`).join("")}</div>`;
      return;
    }
    const matches=rows.filter(f=>tab==="All"||(tab==="Live"?live(f):!live(f))).map(f=>({f,n:rank(f,q)}))
      .filter(x=>Number.isFinite(x.n)).sort((a,b)=>a.n-b.n);
    const players=[];
    for(const f of rows){
      if(tab!=="All"&&(tab==="Live")!==live(f))continue;
      for(const m of f.markets||[])if(/player|goalscorer|goal scorer/i.test(m.key)&&clean(m.name).includes(q))players.push({m,f});
    }
    results.innerHTML=`<div class="strip" style="margin-inline:0;padding-inline:0">${["All","Live","Upcoming"].map(t=>`<button class="${tab===t?"on":""}" data-scope="${t}">${t==="All"?"Football":t}</button>`).join("")}</div>
      <h3>Matches (${matches.length})</h3>
      ${matches.length?'<div class="searchLegend"><span>1</span><span>X</span><span>2</span></div>':ready?"<p>No matching fixtures. Try a shorter name.</p>":"<p>Loading matches…</p>"}
      ${matches.slice(0,limit).map(x=>card(x.f)).join("")}
      ${matches.length>limit?'<button class="moreResults" data-more>Show more ⌄</button>':""}
      ${players.length?"<h3>Players</h3>"+players.map(({m,f})=>`<button class="foundPlayer" data-details="${esc(f.id)}">${esc(m.name)} · ${esc(m.key)}<small>${esc(f.home_team)} vs ${esc(f.away_team)}</small></button>`).join(""):""}`;
  }
  function reset(){tab="All";limit=5;box.scrollTop=0;draw();}
  $("findTeam").onclick=()=>{
    input.value="";box.showModal();reset();input.focus({preventScroll:true});
  };
  input.oninput=reset;
  input.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();remember();input.blur();}};
  box.addEventListener("pointerdown",e=>{
    if(e.target.closest("[data-details]"))remember();
  });
  box.onclick=e=>{
    const b=e.target.closest("button");if(!b)return;
    const d=b.dataset;
    if("backSearch" in d){box.close();return;}
    if("clear" in d){recent=[];persist();}
    if(d.forget!==undefined){recent.splice(Number(d.forget),1);persist();}
    if(d.term){input.value=d.term;remember();reset();return;}
    if(d.scope){tab=d.scope;limit=5;}
    if("more" in d)limit+=10;
    if(b.closest("[data-details]")){remember();input.blur();return;}
    draw();
  };
  return (feed,loaded)=>{
    rows=feed.filter(f=>live(f)||f.status==="SCHEDULED");
    ready=loaded;
    if(box.open&&(input.value||!results.querySelector(".trending button"))&&!$("pendingDetails").open&&!$("simSheet").open)draw();
  };
}
