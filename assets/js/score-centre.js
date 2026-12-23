(() => {
  "use strict";
  const $=id=>document.getElementById(id),main=document.querySelector("main");
  const api=window.VB_PAYMENT_API||(/^(localhost|127\.0\.0\.1)$/.test(location.hostname)?"http://localhost:8781":"https://asakaa-balance.onrender.com");
  const session=()=>{try{return JSON.parse(sessionStorage.getItem("voltabet.session")||localStorage.getItem("voltabet.session")||"null");}catch{return null;}};
  const user=session(),key="score-watch:"+user?.phone;
  const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const normalize=x=>x.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const live=f=>["LIVE","HALF_TIME"].includes(f.status);
  const time=f=>new Date(f.starts_at).toISOString().slice(11,16);
  const date=f=>new Date(f.starts_at).toLocaleDateString("en-GB",{month:"short",day:"numeric",timeZone:"UTC"});
  const stamp=f=>f.status==="LIVE"&&f.running===false?"Paused":f.status==="SCHEDULED"?time(f):f.status==="FINISHED"?"FT":f.status==="HALF_TIME"?"HT":live(f)?(f.minute==null?"LIVE":f.minute+"′"):f.status.replaceAll("_"," ");
  const goal=(f,side)=>f[side+"_score"]??"";
  const src=f=>f.source==="simulation"?(f.published===false?"Virtual Football (hidden)":"Virtual Football"):f.source==="custom"?(f.published?"WinB admin":"Unpublished"):"Provider";
  const badge=f=>`<span class="badge ${esc(f.source)}">${src(f)}</span>`;
  const bell='<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM9 20q3 4 6 0M12 1v2"/></svg>';
  function crest(f,side){
    const path=f[side+"_team_logo"]||"";
    const url=path.startsWith("/api/football/")?api+path:/^https:\/\//.test(path)?path:"";
    return url?`<img loading="lazy" alt="" src="${esc(url)}">`:'<span class="crest">⚽</span>';
  }
  document.addEventListener("error",e=>{if(e.target instanceof HTMLImageElement)e.target.replaceWith("⚽");},true);
  let prefs={stars:[],alerts:[]};
  try{const p=JSON.parse(localStorage.getItem(key));if(Array.isArray(p?.stars)&&Array.isArray(p?.alerts))prefs=p;}catch{}
  const tabs=["All","Live","Upcoming","Results","★ Saved","Alerts"];
  let tab="All",rows=[],selected="",busy=false,toastTimer,initial=true,lastContent="";
  const narrow=()=>matchMedia("(max-width:760px)").matches;
  const actions=f=>`<div class="actions"><button data-star="${esc(f.id)}" aria-label="Save match" aria-pressed="${prefs.stars.includes(f.id)}">${prefs.stars.includes(f.id)?"★":"☆"}</button><button data-bell="${esc(f.id)}" aria-label="Goal alerts" aria-pressed="${prefs.alerts.includes(f.id)}">${bell}</button></div>`;
  function card(f){
    if(!f)return "";
    const team=s=>`<div>${crest(f,s)}<strong>${esc(f[s+"_team"])}</strong></div>`;
    const score=f.home_score==null?time(f):goal(f,"home")+" – "+goal(f,"away");
    const events=[...f.events].sort((a,b)=>b.minute-a.minute).map(e=>`<div class="event"><time>${esc(e.minute)}′</time><b>${esc(e.kind.replaceAll("_"," "))}</b><span>${esc(e.player||f[e.team+"_team"]||"")}</span></div>`).join("");
    return `<article class="box"><div class="hero">${badge(f)}<h2>${esc(f.league)}</h2>
      <div class="meta">${date(f)} · ${time(f)} GMT</div>
      <div class="duel">${team("home")}<div><div class="score">${esc(score)}</div><b class="${live(f)?"live":"meta"}">${f.status==="SCHEDULED"?"Upcoming":esc(stamp(f))}</b></div>${team("away")}</div>
      ${actions(f)}</div>${events||'<div class="empty">No match events reported</div>'}</article>`;
  }
  function draw(){
    const query=normalize($("query").value.trim()),day=$("day").value,source=$("source").value;
    const scope=rows.filter(f=>(!source||source===f.source)&&(!day||f.starts_at.slice(0,10)===day)&&
      (!query||normalize([f.home_team,f.away_team,f.country,f.league].join(" ")).includes(query)));
    $("tabs").innerHTML=tabs.map(t=>`<button data-tab="${t}" aria-pressed="${tab===t}">${t}${t==="Live"?" · "+scope.filter(live).length:""}</button>`).join("");
    const list=scope.filter(f=>tab==="All"||tab==="Live"&&live(f)||tab==="Upcoming"&&f.status==="SCHEDULED"||tab==="Results"&&f.status==="FINISHED"||tab==="★ Saved"&&prefs.stars.includes(f.id)||tab==="Alerts"&&prefs.alerts.includes(f.id));
    $("count").textContent=list.length+" matches";
    const groups=new Map();
    for(const f of list){
      const k=[date(f),f.country,f.league,f.source,f.status].join("|");
      if(!groups.has(k))groups.set(k,[]);
      groups.get(k).push(f);
    }
    const content=Array.from(groups.values(),group=>{
      const first=group[0];
      return `<div class="group"><div class="top"><strong>${esc([first.country==="Virtual Football"?"":first.country,first.league].filter(Boolean).join(" · "))}</strong>${badge(first)}</div>`+
        group.map(f=>`<div class="row ${selected===f.id?"active":""}"><button class="game" data-match="${esc(f.id)}">
        <span class="time ${live(f)?"live":""}">${date(f)}<br>${esc(stamp(f))}</span>
        ${["home","away"].map(s=>`<span class="team">${crest(f,s)}${esc(f[s+"_team"])}<b>${esc(goal(f,s))}</b></span>`).join("")}</button>${actions(f)}</div>`).join("")+"</div>";
    }).join("")||'<div class="empty">No matches here. Try another date, team or filter.</div>';
    if(lastContent!==content){$("matches").innerHTML=content;lastContent=content;}
    const detail=card(list.find(f=>f.id===selected)||list[0]);
    $("detail").innerHTML=detail;
    if($("mobile").open)$("card").innerHTML=card(rows.find(f=>f.id===selected));
  }
  function toast(message){
    clearTimeout(toastTimer);
    const box=$("toast");
    ($("mobile").open?$("mobile"):document.body).append(box);
    box.hidden=false;box.textContent=message;
    toastTimer=setTimeout(()=>box.hidden=true,5500);
  }
  $("back").onclick=()=>$("mobile").close();
  document.addEventListener("click",e=>{
    const d=e.target.closest("button")?.dataset;
    if(!d)return;
    if(d.tab){tab=d.tab;window.scrollTo(0,0);}
    else if(d.match){
      selected=d.match;
      if(narrow())$("mobile").showModal();
    }else if(d.star||d.bell){
      const list=d.star?prefs.stars:prefs.alerts,id=d.star||d.bell;
      if(list.includes(id))list.splice(list.indexOf(id),1);else list.push(id);
      try{localStorage.setItem(key,JSON.stringify(prefs));}catch{}
      toast((d.star?"Favourite":"Goal alerts")+(list.includes(id)?" on":" off"));
      if(d.bell&&list.includes(id)&&window.Notification&&Notification.permission==="default")Notification.requestPermission().catch(()=>{});
    }else return;
    draw();
  });
  for(const id of ["query","source","day"])$(id).oninput=()=>{
    if(id==="query"&&$("query").value.trim())$("day").value="";
    draw();
  };
  function checkGoals(next){
    const old=new Map(rows.map(f=>[f.id,f]));
    for(const f of next){
      const before=old.get(f.id);
      if(!before||!prefs.alerts.includes(f.id)||(!live(f)&&f.status!=="FINISHED"))continue;
      if(!["home","away"].some(s=>Number(f[s+"_score"])>Number(before[s+"_score"])))continue;
      const body=src(f)+" · "+f.home_team+" "+f.home_score+" – "+f.away_score+" "+f.away_team;
      const line=document.createElement("div");line.className="event";line.textContent=body;
      $("recent").prepend(line);
      toast("Goal! "+body);
      if(window.Notification&&Notification.permission==="granted")try{new Notification("BestScore · Goal",{body,tag:"goal-"+f.id});}catch{}
    }
  }
  function deny(){
    rows=[];lastContent="";main.hidden=true;$("gate").hidden=false;$("mobile").close();
    $("matches").replaceChildren();$("detail").replaceChildren();$("card").replaceChildren();$("recent").replaceChildren();
    $("toast").hidden=true;$("state").textContent="Sign in with an admin account to view scores.";
  }
  async function refresh(){
    if(!user?.token||session()?.token!==user.token){deny();return;}
    if(busy)return;
    busy=true;
    const requested=$("day").value;
    try{
      const r=await fetch(api+"/api/admin/score-centre?day="+encodeURIComponent(requested),{headers:{Authorization:"Bearer "+user.token},cache:"no-store",signal:AbortSignal.timeout(18000)});
      if(r.status===401||r.status===403){deny();return;}
      if(!r.ok)throw Error();
      const data=await r.json();
      if(session()?.token!==user.token){deny();return;}
      const rank=f=>live(f)?0:f.status==="SCHEDULED"?1:2;
      const next=data.fixtures.map(f=>({...f,id:String(f.id),starts_at:new Date(f.starts_at).toISOString()})).sort((a,b)=>rank(a)-rank(b)||(rank(a)===2?-1:1)*a.starts_at.localeCompare(b.starts_at));
      if(requested!==$("day").value)return;
      if(initial){$("day").value=new Date(data.now).toISOString().slice(0,10);initial=false;}
      checkGoals(next);rows=next;
      $("state").textContent="";$("gate").hidden=true;main.hidden=false;
      $("sync").textContent="Updated "+new Date(data.now).toISOString().slice(11,19);
      $("update").textContent=data.feedMessage||(data.provider==="unavailable"?"Provider feed unavailable. Showing WinB fixtures.":"");
      draw();
    }catch{(main.hidden?$("state"):$("update")).textContent="Scores unavailable. Retrying automatically…";}
    finally{busy=false;if(requested!==$("day").value&&requested)void refresh();}
  }
  window.addEventListener("storage",refresh);
  window.addEventListener("pageshow",refresh);
  setInterval(refresh,10000);
  refresh();
})();
