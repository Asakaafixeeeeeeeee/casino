// Demo prices are presentation data only. Provider markets use the sportsbook's own renderer.
function pendingDetails({sim,esc,photo,odds,localTime,live,clock,openCount}){
  const box=document.getElementById("pendingDetails");
  box.addEventListener("error",e=>{if(e.target.matches(".teamCrest img"))e.target.remove();},true);
  const get=q=>box.querySelector(q);
  let fixtures=[],current,category="All",panel="Markets",signature="";
  const stars=new Set();
  let lastPrices=new Map();
  const categories=["All","Main","Goals","Half","Bookings","Corners","Handicap","Score"];
  const cell=(label,v,choice=label,line="")=>v==null?`<div class="priceCell">${esc(label)}<b>Locked</b></div>`:
    `<button class="priceCell" data-sel="${esc(choice)}" data-line="${esc(line)}">${esc(label)}<b>${Number(v).toFixed(2)}</b></button>`;
  const grid=(n,body)=>`<div class="priceGrid" style="--cols:${n}">${body}</div>`;
  const heads=names=>names.map(x=>`<small>${esc(x)}</small>`).join("");
  const pair=(values,names=["Yes","No"])=>grid(names.length,names.map((x,i)=>cell(x,values[i])).join(""));
  const triple=(values,names=["Home","Draw","Away"])=>pair(values,names);
  const table=(rows,labels=["Over","Under"])=>grid(labels.length+1,heads(["",...labels])+rows.map(([key,...values])=>
    `<small>${key}</small>`+values.map((v,i)=>cell("",v,labels[i],key)).join("")).join(""));
  function preview(f){
    const list=[];
    const add=(name,cat,body)=>list.push({name,cat,body});
    const [a,x,b]=f.lines["1X2"];
    add("1X2","Main",triple([a,x,b]));
    add("1X2 · 1UP","Main",triple([Math.max(1.01,a*.77),x,Math.max(1.01,b*.65)]));
    add("1X2 · 2UP","Main",triple([Math.max(1.01,a*.94),x,Math.max(1.01,b*.87)]));
    add("1X2 · Never Down","Main",triple([a*1.17,x,b*1.17]));
    add("Over/Under","Goals",table([[0.5,1.03,11],[1.5,1.2,4.4],[2.5,...f.lines["O/U 2.5"]],[3.5,2.55,1.5],[4.5,4.7,1.17],[5.5,8.4,1.05]]));
    add("Over/Under · Early Goals","Goals",table([[1.5,1.18,null],[2.5,1.58,null],[3.5,2.37,null]]));
    const dc=["Home or Draw","Home or Away","Draw or Away"];
    add("Double Chance","Main",triple(f.lines.DC,dc));
    add("Double Chance · 1UP","Main",triple([1.24,null,1.6],dc));
    add("1st Goal","Goals",triple([1.62,16.5,2.55],["Home","None","Away"]));
    add("Handicap","Handicap",table([["0:1",3,4,1.98],["0:2",7,6.3,1.36],["1:0",1.18,6.2,12]],["Home","Draw","Away"]));
    add("Both Teams to Score","Goals",pair(f.lines.BTTS));
    add("Draw No Bet","Main",pair([1.36,2.95],["Home","Away"]));
    const scores=["1:0","2:0","3:0","4:0","2:1","3:1","4:1","3:2","4:2","4:3"];
    const home=[9.3,9.8,15.5,32,8.4,13,28,23,47,120],away=[15,25,65,220,13.5,34,115,36,125,195];
    const columns=[scores.map((s,i)=>cell(s,home[i])),[15,7.3,13,54,250].map((v,i)=>cell(i+":"+i,v)),scores.map((s,i)=>cell(s.split(":").reverse().join(":"),away[i]))];
    add("Correct Score","Score",grid(3,heads([f.home_team,"Draw",f.away_team])+columns.map(c=>"<div>"+c.join("")+"</div>").join(""))+cell("Other",16.5));
    const outcomes=["Home","Draw","Away"];
    add("Half Time / Full Time","Half",grid(3,outcomes.flatMap((h,i)=>outcomes.map((t,j)=>cell(h+" / "+t,[2.7,13,29,5,5.5,10,21,15,6][3*i+j]))).join("")));
    add("Half Time / Full Time Correct Score","Half",grid(2,["0:0 / 0:0","0:0 / 1:0","1:0 / 2:0","0:1 / 1:1","1:1 / 2:1","Other"].map((s,i)=>cell(s,[15,14,16,26,23,1.3][i])).join("")));
    for(const side of ["1st Half","2nd Half"]){
      add(side+" · 1X2","Half",triple(side==="1st Half"?[2.45,2.18,4.4]:[2.24,2.53,4.1]));
      add(side+" · Goals","Half",table([[.5,1.36,3.2],[1.5,2.65,1.42],[2.5,6.8,1.09]]));
    }
    add("Total Bookings","Bookings",table([[2.5,1.35,3.1],[3.5,1.81,1.95],[4.5,2.4,1.53]]));
    add("Red Card","Bookings",pair([4.8,1.16]));
    add("Total Corners","Corners",table([[8.5,1.51,2.55],[9.5,1.85,1.93],[10.5,2.28,1.59]]));
    add("First Corner","Corners",triple([1.75,35,2.05],["Home","None","Away"]));
    return list;
  }
  const classify=k=>/half|HT\/FT/i.test(k)?"Half":/cards|booking/i.test(k)?"Bookings":
    /handicap/i.test(k)?"Handicap":/score|winning margin/i.test(k)?"Score":
    /goals?|over\/under|odd\/even|clean sheet/i.test(k)?"Goals":/corner/i.test(k)?"Corners":"Main";
  const markets=f=>f.simulated&&f.source!=="simulation"?simulation(f):f.demo?preview(f):[...new Set((f.markets||[]).map(m=>m.key))].map(name=>({name,cat:classify(name),body:odds(f,name)}));
  function simulation(f){
    const group=new Map();
    for(const m of f.markets){
      if(!group.has(m.key))group.set(m.key,[]);
      group.get(m.key).push(m);
    }
    const price=m=>cell(m.name,m.locked?null:m.odds);
    return [...group].map(([name,items])=>{
      const cat=items[0].cat;
      if(name==="Correct Score"){
        const cols=[[],[],[]];
        for(const m of items){
          const [x,y]=m.name.split(":").map(Number);
          cols[x===y?1:x>y?0:2].push(price(m));
        }
        return {name,cat,body:grid(3,heads([f.home_team,"Draw",f.away_team])+cols.map(c=>"<div>"+c.join("")+"</div>").join(""))+cell("Other",f.paused||f.other>.999999?null:Math.min(999,.95/f.other))};
      }
      return {name,cat,body:grid(items.length,items.map(price).join(""))};
    });
  }
  function score(f){
    return `<div class="scoreTime"><span data-match-time="${esc(f.id)}">${esc(clock(f))}</span> <b>${f.paused?"GOAL · Updating odds":""}</b></div>
      ${["home","away"].map(side=>`<div class="scoreSide">${crest(f,side)}${esc(f[side+"_team"])}<b>${esc(f[side+"_score"])}</b></div>`).join("")}
      <button data-action="tickets">Open Bets (${openCount()}) ›</button>`;
  }
  function crest(f,side){
    const name=f[side+"_team"];
    const initials=name.split(/[\s-]+/).filter(Boolean).map(w=>w[0]).join("").slice(0,3).toUpperCase();
    const seed=Array.from(name).reduce((v,c)=>(v*31+c.charCodeAt(0))>>>0,0);
    const color=["#b82849","#2357b6","#08725f","#874599","#a94420","#137590"][seed%6];
    const shape=seed%2?"M5 9 32 3 59 9V34Q57 57 32 69Q7 57 5 34Z":"M4 6H60V36Q60 57 32 69Q4 57 4 36Z";
    const image=photo(f[side+"_team_logo"]);
    if(image)return `<span aria-hidden="true" class="teamCrest">${image}</span>`;
    return `<span aria-hidden="true" class="teamCrest">
      <svg viewBox="0 0 64 72" focusable="false">
        <path d="${shape}" fill="${color}" stroke="#ffdc8e" stroke-width="2"/>
        <path d="${shape}" transform="translate(4 4) scale(.875)" fill="none" stroke="#fff" stroke-width="1.5"/>
        <path fill="#ffdc8e" d="m32 11 2 4 5 .6-3.6 3.4.9 5-4.3-2.5-4.3 2.5.9-5-3.6-3.4 5-.6Z"/>
        <path d="M7 27H57V45H7Z" fill="#101724"/>
        <text x="32" y="41" text-anchor="middle" fill="white" font-family="Arial,sans-serif" font-size="15" font-weight="900">${esc(initials)}</text>
        <path fill="#fff" d="M21 49H43L32 59Z"/>
      </svg></span>`;
  }
  function badge(f,side){
    return `<div>${crest(f,side)}<strong>${esc(f[side+"_team"])}</strong></div>`;
  }
  function display(f){
    lastPrices.clear();
    current=f;category="All";panel="Markets";
    signature=JSON.stringify(f);
    box.innerHTML=`<header><button data-action="back" aria-label="Back">‹</button><strong>${esc(f.home_team)} vs ${esc(f.away_team)}</strong><a href="sports.html" aria-label="Sports home">⌂</a></header>
      <div class="matchHero"><div class="fixtureTools"><b>${f.demo||f.simulated?'<a style="color:inherit;padding:8px" href="terms.html#marked-football" aria-label="Fictional match rules"><span style="display:inline-block;background:#ffcf50;color:#000;font:bold 17px/18px system-ui;padding:0 4px;border-radius:5px;text-align:center">~</span></a>':live(f)?"LIVE":"Upcoming"}</b><select aria-label="Switch match"><option disabled selected>Switch match</option>${fixtures.map((m,i)=>`<option value="${i}">${esc(m.home_team)} vs ${esc(m.away_team)}</option>`).join("")}</select></div>
      <div>${esc([f.simulated?"":f.country,f.league].filter(Boolean).join(" · "))}</div>
      <div class="versus">${badge(f,"home")}<div>${esc(localTime(f,{weekday:"short",month:"short",day:"numeric"}))}<strong>${esc(localTime(f,{hour:"numeric",minute:"2-digit"}))}</strong></div>${badge(f,"away")}</div>
      <small>ID ${esc(f.id)} · Ghana time${f.markets?.some(m=>m.estimate)?" | WINBCASINO estimates only":""}</small></div>
      <div class="marketTools"><div class="matchTabs">${["Markets","Stats","Codes"].map(t=>`<button data-panel="${t}">${t}</button>`).join("")}</div>
      <div class="strip"><button data-action="search" aria-label="Search markets"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="M15 15L22 22"/></svg></button><button data-cat="Saved" aria-label="Saved markets">★</button>${categories.map(c=>`<button data-cat="${c}">${c}</button>`).join("")}</div>
      <input type="search" placeholder="Search markets" aria-label="Market name" hidden></div><div class="marketBody"></div>`;
    const hero=get(".matchHero");
    hero.insertAdjacentHTML("afterbegin",`<div class="crestBackdrop" aria-hidden="true">${crest(f,"home")}${crest(f,"away")}</div>`);
    if(live(f)){
      get(".versus").outerHTML='<div class="scoreBox">'+score(f)+'</div>';
      get(".matchTabs").hidden=true;
      box.querySelectorAll("[data-cat]").forEach(b=>{
        if(f.simulated&&f.source!=="simulation"&&["Bookings","Corners","Half"].includes(b.dataset.cat))b.hidden=true;
      });
    }
    get("select").onchange=e=>display(fixtures[Number(e.target.value)]);
    get("input").oninput=draw;
    draw();box.scrollTop=0;
    box.dispatchEvent(new CustomEvent("markets-ready",{detail:!f.simulated&&!f.demo}));
  }
  function draw(){
    const root=get(".marketBody"),f=current;
    box.querySelectorAll("[data-panel],[data-cat]").forEach(b=>b.classList.toggle("on",b.dataset.panel===panel||b.dataset.cat===category));
    get(".strip").hidden=panel!=="Markets";
    if(panel!=="Markets"){
      get("input").hidden=true;
      root.innerHTML=panel==="Stats"?`<p>${esc(f.league)} · ${f.simulated?"":esc(f.country)}</p><p>Match statistics are unavailable before kickoff.</p>`:`<p>Match ID · ${esc(f.id)}</p><p>No booking code available.</p>`;
      return;
    }
    const query=get("input").hidden?"":get("input").value.trim().toLowerCase();
    const closed=new Set([...root.querySelectorAll("details:not([open])")].map(d=>d.dataset.name));
    root.innerHTML=markets(f).filter(m=>(category==="All"||m.cat===category||category==="Saved"&&stars.has(m.name))&&m.name.toLowerCase().includes(query)).map(m=>
      `<section><button class="star" aria-label="Save ${esc(m.name)}" aria-pressed="${stars.has(m.name)}" data-star="${esc(m.name)}">★</button><details data-name="${esc(m.name)}" ${closed.has(m.name)?"":"open"}><summary>${esc(m.name)}</summary>${m.body}</details></section>`
    ).join("")||"<p>No markets in this view.</p>";
    if(f.demo||f.simulated)root.querySelectorAll("[data-sel]").forEach(b=>{
      const market=b.closest("details").dataset.name+(b.dataset.line?" "+b.dataset.line:"");
      b.outerHTML=`<button class="priceCell" ${sim.attr(f,market,b.dataset.sel,Number(b.querySelector("b").textContent))}>${b.innerHTML}</button>`;
    });
    sim.mini();
  }
  box.addEventListener("click",e=>{
    const b=e.target.closest("button");
    if(!b)return;
    const d=b.dataset;
    if(d.action==="tickets"){box.close();document.querySelector('[data-view="open"]').click();return;}
    if(d.action==="back")return box.close();
    if(d.action==="search"){
      const input=get("input");input.hidden=!input.hidden;
      if(!input.hidden)input.focus({preventScroll:true});
    }else if(d.star!==undefined){
      if(stars.has(d.star))stars.delete(d.star);else stars.add(d.star);
      b.setAttribute("aria-pressed",String(stars.has(d.star)));
      if(category!=="Saved")return;
    }else if(d.panel||d.cat){
      if(d.panel)panel=d.panel;
      if(d.cat)category=d.cat;
      box.scrollTop=get(".matchHero").offsetHeight;
    }else return;
    draw();
  });
  box.onclose=()=>{document.body.classList.remove("viewingMatch");current=null;};
  return {
    simulating:()=>!!current?.simulated&&current.source!=="simulation",
    count:f=>markets(f).length,
    open(id){const f=fixtures.find(x=>String(x.id)===id);if(!f)return;display(f);document.body.classList.add("viewingMatch");box.showModal();sim.mini();box.scrollTop=0;},
    update(rows){
      fixtures=rows.filter(f=>f.status==="SCHEDULED"||live(f));
      if(!current)return;
      const f=fixtures.find(x=>x.id===current.id);
      if(!f){box.close();return;}
      if(live(f)&&get(".scoreBox")){
        current=f;
        get(".scoreTime span").textContent=clock(f);
        get(".scoreTime b").textContent=f.paused?"Updating odds":"";
        box.querySelectorAll(".scoreSide b").forEach((b,i)=>b.textContent=(i?f.away_score:f.home_score)??"");
        get(".scoreBox [data-action=tickets]").textContent="Open Bets ("+openCount()+") >";
        const next=JSON.stringify(f.markets);
        if(next!==signature){
          const top=box.scrollTop;
          if(!get(".scoreBox").dataset.locked)lastPrices=new Map([...box.querySelectorAll("details")].map(el=>[el.dataset.name,[...el.querySelectorAll(".priceCell b")].map(b=>Number(b.textContent))]));
          get(".scoreBox").dataset.locked=f.paused?"yes":"";
          draw();
          for(const el of box.querySelectorAll("details")){
            const previous=lastPrices.get(el.dataset.name);
            if(!previous)continue;
            el.querySelectorAll(".priceCell b").forEach((b,i)=>{
              const delta=Number(b.textContent)-previous[i];
              if(delta)b.classList.add(delta>0?"up":"down");
            });
          }
          box.scrollTop=top;
          signature=next;
        }
        if(f.simulated)return;
       }else if(JSON.stringify(f)!==signature){
        if(f.status!==current.status){display(f);return;}
        const top=box.scrollTop;
        current=f;signature=JSON.stringify(f);
        draw();box.scrollTop=top;return;
      }
      if(!f.demo)box.querySelectorAll("[data-pick]").forEach(b=>{
        const temp=document.createElement("div");temp.innerHTML=odds(f,b.closest("details").dataset.name);
        const fresh=[...temp.querySelectorAll("[data-pick]")].find(x=>x.dataset.pick===b.dataset.pick);
        if(fresh){b.className=fresh.className;b.disabled=fresh.disabled;}
      });
    }
  };
}
