window.scoreReviewAdmin=(panel,api,esc)=>{
 const root=document.createElement("section");
 root.className="matchDesk";
 root.innerHTML=`<details class="deskCard"><summary>Score Correction &amp; Resettlement</summary>
 <p>Finished custom matches only. A different admin must independently verify the official result. Cashouts stay final. Extra winnings are credited and overpayments flagged for review. No automatic debits.</p>
 <button type="button" class="btn btn-ghost" data-refresh>Refresh reviews</button>
 <p role="status" style="color:#ffce50;position:sticky;top:0;background:#191b22;z-index:1"></p><div></div></details>`;
 panel.prepend(root);
 const box=root.querySelector("details"),view=box.querySelector("div"),status=box.querySelector("[role=status]");
 const when=x=>new Date(x).toLocaleString("en-GB",{timeZone:"Africa/Accra"});
 const label=m=>esc(m.home)+" v "+esc(m.away)+" &middot; "+when(m.starts_at)+" GMT";
 const reason='<label>Reason<textarea name="reason" required minlength="10" maxlength="500" rows="3" style="width:100%;padding:10px;color:white;background:#101116;border:1px solid #505364;border-radius:10px"></textarea></label>';
 const amount=n=>"GHS "+Number(n||0).toFixed(2);
 let busy=false;
 function card(r){
   const pending=r.state==="PENDING";
   return `<details ${pending?"open":""} style="overflow-wrap:anywhere;padding:12px 0">
    <summary>${label(r)} &middot; ${esc(r.state)}</summary>
    <h3>${r.old_home} - ${r.old_away} &rarr; ${r.new_home} - ${r.new_away}</h3>
    <p>Submitted by ${esc(r.proposer)} on ${when(r.created_at)} GMT</p>
    <p>${esc(r.reason)}</p>
    <a style="color:#ffcd4a" target="_blank" rel="noopener noreferrer" href="${esc(r.evidence)}">${esc(r.evidence)}</a>
    ${pending?r.can_review?`<form class="fb-admin-form" data-id="${esc(r.id)}">
     ${reason}
     <label><input type="checkbox" name="verified"> I independently verified this final score against the official result.</label>
     <button class="btn btn-primary" value="approve">Approve and resettle</button>
     <button class="btn btn-ghost" value="reject">Reject correction</button></form>`:"<p>Waiting for another admin.</p>":
     `<p>Reviewed by ${esc(r.reviewer)} on ${when(r.decided_at)} GMT</p><p>${esc(r.decision_note)}</p>
     <p>${r.tickets} tickets &middot; Credited ${amount(r.credits)}</p>
     ${Number(r.excess)>0?"<b>Overpayment to review &middot; "+amount(r.excess)+"</b>":""}`}
   </details>`;
 }
 function render({reviews,games}){
   const pending=reviews.filter(r=>r.state==="PENDING");
   const available=games.filter(g=>!pending.some(r=>r.fixture===g.id));
   view.innerHTML=`<h3>Pending reviews (${pending.length})</h3>${pending.map(card).join("")}
   <h3>Request a correction</h3>
   ${available.length?`<form class="fb-admin-form" id="scoreProposal">
     <label>Finished match<select name="game" required style="max-width:100%"><option value="">Choose a match</option>
     ${available.map((m,i)=>`<option value="${i}">${label(m)} &middot; ${m.home_score} - ${m.away_score}</option>`).join("")}</select></label>
     <p data-current></p><div class="reviewGrid">
     <label>Correct home goals<input required type="number" name="home" min="0" max="99" inputmode="numeric"></label>
     <label>Correct away goals<input required type="number" name="away" min="0" max="99" inputmode="numeric"></label></div>
     <label>Official result link<input name="evidence" type="url" required maxlength="1000" placeholder="https://"></label>
     ${reason}<button class="btn btn-primary" value="propose">Submit for review</button></form>`:"<p>No other finished custom matches.</p>"}
     <h3>Decision history</h3>${reviews.filter(r=>r.state!=="PENDING").map(card).join("")}`;
   const select=view.querySelector("select");
   if(select)select.onchange=()=>{
     const game=available[select.value];
     view.querySelector("[data-current]").textContent=game?game.home+" "+game.home_score+" - "+game.away_score+" "+game.away:"";
   };
   view.onsubmit=e=>{
     e.preventDefault();
     const form=e.target,fields=new FormData(form),action=e.submitter?.value;
     const body={action,reason:fields.get("reason"),id:form.dataset.id,verified:fields.has("verified")};
     if(action==="propose"){
       const g=available[fields.get("game")];
       Object.assign(body,{id:g.id,oldHome:g.home_score,oldAway:g.away_score,home:Number(fields.get("home")),away:Number(fields.get("away")),evidence:fields.get("evidence")});
     }else if(action==="approve"){
       if(!body.verified){status.textContent="Verify the result before approval.";form.elements.verified.focus();return;}
       if(!confirm("Apply this score, recalculate tickets, credit additional winnings and record the correction in affected players' transaction histories?"))return;
     }else if(action!=="reject"||!confirm("Reject this correction?"))return;
     refresh(body);
   };
 }
 async function refresh(body){
   if(busy)return;
   busy=true;
   status.textContent="Loading...";
   const path="/football/corrections";
   try{
     if(body){
       const r=await api(path,body);
       if(!r.ok)throw Error(r.data?.message||r.data?.error||"Unable to confirm the decision. Refresh before retrying.");
       view.replaceChildren();
     }
     const response=await api(path);
     if(!response.ok)throw Error("Could not load reviews. Refresh to check the latest state.");
     render(response.data);
     status.textContent=body?"Saved.":"";
   }catch(error){status.textContent=error.message;}
   finally{busy=false;}
 }
 box.ontoggle=()=>{if(box.open)refresh();};
 box.querySelector("[data-refresh]").onclick=()=>refresh();
 if(new URLSearchParams(location.search).get("review")==="score")box.open=true;
};
