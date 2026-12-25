window.fixturePartnerAdmin=(panel,api,esc)=>{
 const root=document.createElement("section");
 root.className="matchDesk";
 panel.prepend(root);
 root.innerHTML='<details class="deskCard"><summary>Match partners</summary><p role="status"></p><div></div></details>';
 const box=root.querySelector("details"),note=root.querySelector("p"),view=root.querySelector("div");
 const btn=(label,op,id="")=>`<button type="button" class="btn btn-primary btn-sm" data-op="${op}" data-ref="${esc(id)}">${label}</button>`;
 let busy=false,data;
 async function refresh(body){
   if(busy)return;
   busy=true;note.textContent="Loading...";
   try{
     const call=async b=>{
       const r=await api("/football/partners",b);
       if(!r.ok)throw Error(r.data?.message||"Could not load partners. Try again.");
       return r.data;
     };
     if(body)await call(body);
     data=await call();
     const url=new URL("match-partner.html",location.href).href+"#"+data.invite;
     view.innerHTML=`<p>Anyone with the link can apply. Verify phone ownership before approval.</p>
       <input readonly aria-label="Partner signup link" style="width:100%;margin-bottom:10px" value="${esc(url)}">
       <div class="deskBar">${btn("Copy link","copy")} ${btn("Reset link","rotate")} ${btn("Refresh","reload")}</div>
       <h3>Partner accounts</h3>
       ${data.partners.map(p=>`<div class="deskBar"><strong>${esc(p.phone)} &middot; ${esc(p.status)}</strong>
       ${p.status!=="active"?btn("Approve partner","active",p.id):""} ${p.status!=="blocked"?btn("Block","blocked",p.id):""}</div>`).join("")||"No applications yet."}
       <h3>Live and upcoming partner matches</h3><p>Approve betting for each fixture separately. Approved partners submit private fixtures for review.</p>
       ${data.matches.map(m=>{
         const owner=data.partners.find(p=>p.id===m.partner_id);
         return `<details ${m.status!=="SCHEDULED"?"open":""}><summary>${esc(m.status)} &middot; ${esc(m.home)} v ${esc(m.away)} &middot; ${m.approved?"Markets published":m.rejected?"Rejected":m.status==="LIVE"?"Awaiting approval":m.published?"Betting closed":"Private submission"}</summary>
         ${m.report?"<p>Partner report "+Number(m.report.hs)+" - "+Number(m.report.away)+" at "+new Date(m.report.at).toLocaleString()+". Official score "+Number(m.home_score)+" - "+Number(m.away_score)+". Verify and enter in Match controls.</p>":""}
         <p>${esc(m.league)} &middot; ${new Date(m.starts_at).toLocaleString()} &middot; ${esc(owner?.phone||"")}<br>
         Stake limit GHS ${esc(String(m.max_stake??"default"))} / Payout limit GHS ${esc(String(m.max_payout??"default"))}</p>
         ${m.status==="LIVE"&&m.partial_live?btn("Approve remaining live markets","extendLive",m.id):""}
         ${m.status==="LIVE"&&!m.approved&&!m.rejected&&owner?.status==="active"?`<p>Verify the official score ${Number(m.home_score)} - ${Number(m.away_score)} before opening live 1X2. Enter current decimal prices.</p><div class="reviewGrid">${["Home","Draw","Away"].map(n=>`<label>${n}<input type="number" inputmode="decimal" min="1.0001" max="99999.9999" step="0.0001" required></label>`).join("")}</div>${btn("Approve all eligible live markets","livePrices",m.id)} ${btn("Reject live betting","rejectLive",m.id)}`:""}
         ${m.status==="SCHEDULED"&&!m.approved&&m.review.length?`<div style="max-height:40vh;overflow:auto">${m.review.map(l=>`<div>${esc(l.key)} / ${esc(l.name)} <b>${Number(l.odds)}</b></div>`).join("")}</div>
         ${owner?.status==="active"?btn("Approve game and open betting","approveMarkets",m.id):"Partner inactive"}`:""}</details>`;
       }).join("")||"No upcoming matches."}`;
     const pending=data.matches.filter(m=>m.status==="LIVE"&&!m.approved&&!m.rejected);
     if(pending.length){
       const title=document.createElement("h3");
       title.textContent="Live approval requests ("+pending.length+")";
       for(const m of pending.reverse()){
         const card=view.querySelector('[data-ref="'+m.id+'"]')?.closest("details");
         if(card)view.prepend(card);
       }
       view.prepend(title);
     }
     note.textContent=body?"Saved.":"";
   }catch(e){note.textContent=e.message;}
   finally{busy=false;}
 }
 box.ontoggle=()=>{if(box.open)refresh();};
 if(new URLSearchParams(location.search).get("review")==="live")box.open=true;
 view.onclick=async e=>{
   const op=e.target.dataset.op,id=e.target.dataset.ref;
   if(!op||busy)return;
   if(op==="reload")return refresh();
   if(op==="copy"){
     const field=view.querySelector("input");
     try{await navigator.clipboard.writeText(field.value);note.textContent="Link copied.";}
     catch{field.select();note.textContent="Copy the selected link.";}
     return;
   }
   if(op==="extendLive"){
     const m=data.matches.find(x=>x.id===id);
     if(confirm("Open remaining automatically priced live markets for "+m.home+" v "+m.away+" at "+m.home_score+" - "+m.away_score+"? Existing 1X2 prices stay unchanged. Unavailable selections stay locked."))await refresh({action:op,id,start:m.starts_at,hs:m.home_score,as:m.away_score});
     return;
   }
   if(op==="livePrices"){
     const m=data.matches.find(x=>x.id===id);
     const fields=Array.from(e.target.closest("details").querySelectorAll("input"));
     if(fields.length!==3||fields.some(x=>!x.reportValidity()))return;
     const prices=fields.map(x=>x.valueAsNumber);
     if(confirm("Open all eligible live markets using automatic pricing and 1X2 for "+m.home+" v "+m.away+" with prices "+prices.join(" / ")+"?"))await refresh({action:op,id,prices,full:true,start:m.starts_at,hs:m.home_score,as:m.away_score});
     return;
   }
   const prompts={rejectLive:"Reject live betting for this match? The score will stay visible and the markets will remain closed.",rotate:"Invalidate the old signup link?",active:"Allow this partner to submit fixtures?",blocked:"Block this partner and sign them out?",approveMarkets:"Open real-money betting at the listed prices and lock partner scheduling?"};
   if(confirm(prompts[op]))refresh({action:op,id,start:data.matches.find(m=>m.id===id)?.starts_at});
 };
};
