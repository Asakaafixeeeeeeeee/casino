(()=>{
"use strict";
const root=document.getElementById("desk"),note=document.getElementById("feedback");
const esc=x=>{const e=document.createElement("div");e.textContent=String(x??"");return e.innerHTML.replaceAll('"',"&quot;")};
const endpoint=(["localhost","127.0.0.1"].includes(location.hostname)?"http://localhost:8781":"https://asakaa-balance.onrender.com")+"/api/fixture-partners";
const invite=location.hash.slice(1);
const key="winb.fixture.session";
let token=localStorage.getItem(key)||"",working=false,store;
async function api(body){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),25000);
 try{
   const r=await fetch(endpoint,{method:body?"POST":"GET",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body),signal:ctrl.signal});
   const data=await r.json();
   if(!r.ok){if(r.status===401&&token){clear();auth(false);}throw Error(data.message||"Request failed. Try again.");}
   return data;
 }finally{clearTimeout(timer);}
}
function clear(){localStorage.removeItem(key);token="";store=null;}
async function work(fn){
 if(working)return;
 working=true;note.textContent="Please wait...";
 try{await fn();note.textContent="";}catch(e){note.textContent=e.message;}finally{working=false;}
}
const read=file=>new Promise((resolve,reject)=>{
 if(!file?.size)return resolve("");
 if(file.size>524288)return reject(Error("Choose an image up to 512 KB."));
 const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error("Cannot read logo"));reader.readAsDataURL(file);
});
function flash(_,message){note.textContent=message;}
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
function builder(){return form("create",        '<h4>Fixture</h4>'+field("country","Country","Ghana")+field("league","Competition")+field("home","Home team")+field("away","Away team")+
        field("start","Kickoff (local time)","","datetime-local")+'<h4>Timing &middot; Kickoff starts at 0 : 0</h4>'+scores()+
        '<h4>Optional limits (GHS)</h4>'+field("max_stake","Max stake per bet","","number",'min="1" step="0.01"')+
        field("max_payout","Max payout per bet","","number",'min="1" step="0.01"')+
        '<h4>Logos</h4>'+logos()+check("generate","Include markets",true)+preview(store.preview)+btn("Publish match"));}
const intro=html=>{root.innerHTML='<section class="deskCard" id="intro">'+html+'</section>';};
function auth(create){
 intro(`<h1>${create?"Create partner account":"Partner sign in"}</h1>
 <p>${create?"Use your Ghana mobile number. An admin will review your account before you can submit games.":"Sign in to manage your own fixtures."}</p>
 <form id="login"><label>Mobile number<input required name="phone" type="tel" autocomplete="username" placeholder="024 000 0000"></label>
 <label>Four-digit PIN<input required name="pin" type="password" pattern="[0-9]{4}" inputmode="numeric" maxlength="4" autocomplete="${create?"new-password":"current-password"}"></label>
 ${btn(create?"Create account":"Sign in")}</form>
 ${invite?'<button class="btn btn-ghost" id="switch">'+(create?"Already registered? Sign in":"Create account")+'</button>':"<p>New partner? Ask the admin for a signup link.</p>"}`);
 const flip=document.getElementById("switch");
 if(flip)flip.onclick=()=>{note.textContent="";auth(!create);};
 document.getElementById("login").onsubmit=e=>{
   e.preventDefault();
   work(async()=>{
     const result=await api({...Object.fromEntries(new FormData(e.target)),mode:create?"create":"login",invite});
     token=result.token;localStorage.setItem(key,token);
     await load();
   });
 };
}
const time=x=>new Date(x).toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"short"});
let adminMode=false;
async function adminCall(body,create=false){
 const session=JSON.parse(sessionStorage.getItem("voltabet.session")||localStorage.getItem("voltabet.session")||"null");
 if(!session?.token)throw Error("Sign in to WinB as an admin in this browser first.");
 const r=await fetch(endpoint.replace("/fixture-partners","/admin/football/"+(create?"control":"partners")),{
 method:body?"POST":"GET",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.token},body:JSON.stringify(body)});
 const data=await r.json();
 if(!r.ok)throw Error(data.message||"Admin access required. Sign in to WinB and try again.");
 return data;
}
async function adminDesk(){
 const data=await adminCall();
 adminMode=true;store=data;
 root.innerHTML='<section class="deskCard"><div class="deskBar"><b>Admin &middot; Quick publish</b>'+btn("Exit shortcut",'id="exit"')+'</div><p>Review prices before publishing. Site betting rules still apply.</p></section>'+
 '<section class="deskCard"><h2>Partner fixtures without markets</h2>'+data.matches.filter(m=>!m.approved).map(m=>{
 const live=m.status==="LIVE";
 return '<details><summary>'+esc(m.home)+' v '+esc(m.away)+' / '+esc(m.status)+'</summary><p>'+time(m.starts_at)+' &middot; '+Number(m.home_score)+' - '+Number(m.away_score)+'</p>'+
 (live?'<p>Verify the live score and enter current 1X2 prices.</p>'+["Home","Draw","Away"].map(n=>field(n,n,"","number",'min="1.0001" max="99999.9999" step="0.0001"')).join(""):
 '<div style="max-height:35vh;overflow:auto">'+m.review.map(l=>'<div>'+esc(l.key)+' / '+esc(l.name)+' &middot; '+Number(l.odds)+'</div>').join("")+'</div>')+
 (live||m.status==="SCHEDULED"&&m.review.length?btn(live?"Open live 1X2":"Approve reviewed markets",'data-open="'+esc(m.id)+'"'):"No prices available")+'</details>';
 }).join("")+'</section><section class="deskCard"><h2>Create pending match</h2>'+builder()+'</section>';
 root.querySelector("#exit").onclick=()=>location.reload();
 root.querySelectorAll("[data-open]").forEach(button=>button.onclick=()=>work(async()=>{
 const m=data.matches.find(x=>x.id===button.dataset.open);
 const live=m.status==="LIVE",prices=Array.from(button.parentNode.querySelectorAll("input"),i=>i.valueAsNumber);
 if(live&&prices.some(x=>!Number.isFinite(x)||x<=1))throw Error("Enter all three current prices.");
 if(!confirm("Open real-money betting for "+m.home+" v "+m.away+" at these prices?"))return;
 await adminCall({action:live?"livePrices":"approveMarkets",id:m.id,start:m.starts_at,hs:m.home_score,as:m.away_score,prices});
 button.parentNode.textContent="Markets published.";
 }));
 bindForms();
}
async function load(){
 store=await api();
 const active=store.status==="active";
 root.innerHTML=`<section class="deskCard"><div class="deskBar"><strong>${esc(store.phone)}</strong>${btn("Sign out",'id="logout"')}</div>
 ${active?"":'<h2>Waiting for approval</h2><p>Your partner account is registered. You can submit games after an admin approves it.</p>'}
 ${btn("Refresh",'id="refresh"')}</section>`;
 root.querySelector("#logout").onclick=()=>work(async()=>{try{await api({action:"logout"});}finally{clear();auth(false);}});
 root.querySelector("#refresh").onclick=()=>work(load);
 if(!active)return;
 root.insertAdjacentHTML("beforeend",`<section class="deskCard"><h2>My matches</h2>
 ${store.matches.map(m=>`<details ${["LIVE","HALF_TIME"].includes(m.status)?"open":""}><summary>${esc(m.home)} v ${esc(m.away)} &middot; ${esc(m.status)}</summary>
 <p>${esc(m.league)} &middot; ${time(m.starts_at)}<br>${m.approved?"Markets published. Individual selections may close.":m.published?"Betting closed. Admin must approve prices in Match partners.":"Private submission. Awaiting game approval."}</p>
 ${["LIVE","HALF_TIME"].includes(m.status)?form("score",
 '<input type="hidden" name="id" value="'+esc(m.id)+'"><input type="hidden" name="homeBefore" value="'+Number(m.home_score??0)+'"><input type="hidden" name="awayBefore" value="'+Number(m.away_score??0)+'">'+
 field("hs",esc(m.home),m.home_score??0,"number",'required min="0" max="99"')+field("as",esc(m.away),m.away_score??0,"number",'required min="0" max="99"')+
 (m.approved?"<p>Admin must confirm scores for betting matches."+(m.report?" Last report "+Number(m.report.hs)+" - "+Number(m.report.away):"")+"</p>":"")+btn(m.approved?"Report score":"Update score")):""}
 ${["SCHEDULED","LIVE","HALF_TIME"].includes(m.status)?form("limits",
 '<input type="hidden" name="id" value="'+esc(m.id)+'">'+
 field("max_stake","Max stake per new bet (GHS)",m.max_stake??"","number",'min="1" step="0.01"')+
 field("max_payout","Max payout per new bet (GHS)",m.max_payout??"","number",'min="1" step="0.01"')+
 (m.approved?"<p>After approval, you can only lower limits. Existing bets stay unchanged.</p>":"")+btn("Save limits")):""}
 ${!m.approved&&m.status==="SCHEDULED"&&(!m.published||Date.parse(m.starts_at)>Date.now())?form("reschedule",field("start","Kickoff (local time)",local(m.starts_at),"datetime-local")+'<input type="hidden" name="id" value="'+esc(m.id)+'">'+btn("Change kickoff")):""}</details>`).join("")||"<p>Your submitted fixtures will appear here.</p>"}</section>
 <section class="deskCard"><h2>Create pending match</h2><p>Only you and admins see your submission until an admin approves the game and markets together. Existing clubs keep their saved logos.</p>
 ${builder()}</section>`);
 bindForms();
}
function bindForms(){
 const create=root.querySelector('[data-action=create]');
 create.elements.generate.checked=true;
 create.elements.generate.disabled=true;
 if(!adminMode){
   create.querySelector('button:not([type])').textContent='Submit for approval';
   create.insertAdjacentHTML("beforeend",check("confirmAdmin","Also approve betting with my signed-in WinB admin account",false));
 }
 if(adminMode){
   create.querySelector("button:not([type])").textContent="Publish with markets";
 }
 const review=create.querySelector(".marketReview");
 create.elements.generate.onchange=()=>{
   review.hidden=!create.elements.generate.checked;
   review.querySelectorAll("input").forEach(i=>i.disabled=review.hidden);
 };
 review.querySelector("[data-fold]").onclick=e=>{
   const expand=e.target.textContent!=="Collapse all";
   review.querySelectorAll("details").forEach(d=>d.open=expand);
   e.target.textContent=expand?"Collapse all":"Expand all";
 };
 root.querySelectorAll("form[data-action]").forEach(f=>f.onsubmit=e=>{
   e.preventDefault();
   work(async()=>{
     const b=Object.fromEntries(new FormData(f));
     b.action=f.dataset.action;if(b.action==="create"||b.action==="reschedule")b.start=new Date(b.start).toISOString();
     if(f===create){
       for(const k of ["logo","home_logo","away_logo"]){
         b[k]=await read(b[k+"_file"])||b[k];delete b[k+"_file"];
       }
       b.generate=f.elements.generate.checked;
       if(b.generate)b.review=store.preview.map((l,i)=>({...l,odds:f.querySelector('[data-price="'+i+'"]').valueAsNumber}));
     }
     if(adminMode){
       if(f!==create||!b.generate||!b.review?.length||Date.parse(b.start)<=Date.now())throw Error("Choose a future kickoff and check the prices.");
       if(!confirm("Publish "+b.home+" v "+b.away+" with "+b.review.length+" selections for real-money betting?"))return;
       await adminCall(b,true);
       create.reset();window.scrollTo(0,0);
       root.querySelector(".deskCard p").textContent="Published with markets. Check Sports for betting availability.";
       return;
     }
     const approve=f===create&&!!f.elements.confirmAdmin?.checked;
     if(approve){
       await adminCall();
       if(!confirm("Publish this match and approve these prices for real-money betting?"))return;
     }
     const saved=await api(b);
     let message=b.action==="limits"?"Limits saved.":"";
     if(approve){
       try{
         await adminCall({action:"approveMarkets",id:saved.id,start:b.start});
         message="Published with approved markets. Site betting rules apply.";
       }catch{message="Match submitted. Approval unconfirmed. Check My matches before retrying.";}
     }else if(f===create)message="Submitted for review. The match stays private until approved.";
     await load();
     if(message)root.querySelector(".deskCard").insertAdjacentHTML("beforeend","<p>"+message+"</p>");
     window.scrollTo(0,0);if(b.action==="score")root.querySelector(".deskCard").insertAdjacentHTML("beforeend",saved.report?"<p>Score sent for admin review.</p>":"<p>Score updated.</p>");
   });
 });
}
intro('<img src="assets/img/winb-mark.svg" width="55" alt=""><h1>Are you a partner?</h1><p>Create and manage football fixtures for WinB.</p>'+btn("Yes, continue")+'<button class="btn btn-ghost" id="quick">Admin quick publish</button>');
document.getElementById("quick").onclick=()=>work(adminDesk);
root.querySelector("button").onclick=()=>{if(!working)token?work(load):auth(!!invite);};
})();