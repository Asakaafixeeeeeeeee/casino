(() => {
  const field="display:block;width:100%;box-sizing:border-box;padding:10px;border:1px solid #50515b;border-radius:9px;background:#17181e;color:white;font:inherit;margin:8px 0";
  function compose(target,name,api,sheet){
    const s=sheet("Send a pop-up");
    s.set(`<form data-compose>
      <p style="margin:0 0 14px">To <strong></strong></p>
      <label>Message<textarea required maxlength="400" rows="5" style="${field}" placeholder="What should the player know?"></textarea></label>
      <label style="display:flex;gap:10px;align-items:center;margin:16px 0"><input type="checkbox" style="width:19px;height:19px"> Include a button to open a page</label>
      <div hidden><select aria-label="Destination" style="${field}">
        <option value="me">Me</option><option value="deposit">Deposit</option><option value="casino">Casino</option>
        <option value="history">Bet history</option><option value="sports">Sports</option><option value="support">Support</option>
      </select></div>
      <p class="hint">Shown once when the player is signed in. They can dismiss it without opening the page.</p>
      <button type="submit" class="btn btn-primary btn-block">Send pop-up</button><p role="status"></p></form>`);
    const form=s.body.querySelector("form"),toggle=form.querySelector("input"),select=form.querySelector("select");
    form.querySelector("strong").textContent=name;
    toggle.onchange=()=>{select.parentElement.hidden=!toggle.checked;};
    let id=crypto.randomUUID();
    form.oninput=()=>{id=crypto.randomUUID();};
    form.onsubmit=async e=>{
      e.preventDefault();
      const btn=form.querySelector("button"),status=form.querySelector("[role=status]");
      const message=form.querySelector("textarea").value.trim();
      if(!message){status.textContent="Enter a message.";return;}
      if(btn.disabled||!confirm("Send this once to "+name+"?\n\n"+message))return;
      const destination=toggle.checked?select.value:"";
      for(const el of form.elements)el.disabled=true;
      const finish=text=>{
        status.textContent=text;
        btn.type="button";
        btn.textContent="Done";
        btn.disabled=false;
        btn.onclick=()=>s.close();
        form.onsubmit=event=>event.preventDefault();
      };
      btn.textContent="Sending…";
      status.textContent="Waiting for the server.";
      let timer,r;
      try{
        r=await Promise.race([
          api("/player-notices",{target,message,destination,id}),
          new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000);})
        ]);
      }catch{r=null;}
      finally{clearTimeout(timer);}
      if(!r||(!r.ok&&(!r.status||r.status>=500))){
        finish("Queue status unknown. The request may have succeeded. Avoid sending a duplicate.");
        return;
      }
      if(!r.ok){
        btn.textContent="Send pop-up";
        status.textContent=r.data?.message||"Unable to send. Try again.";
        for(const el of form.elements)el.disabled=false;
        return;
      }
      finish((r.data.duplicate?"Already queued.":"Queued for "+r.data.count+" account(s).")+" Delivery has not been confirmed.");
    };
  }
  window.adminControls={
    all(panel,api,sheet){
      const button=document.createElement("button");
      button.className="btn btn-primary btn-sm";
      button.textContent="Send pop-up to all players";
      button.onclick=()=>compose("all","all current players",api,sheet);
      panel.querySelector("#plCount").before(button);
    },
    async player(body,id,p,api,sheet){
      const root=body.querySelector("[data-player-controls]");
      if(!root)return;
      root.innerHTML=`<section class="adm-card" style="padding:14px;margin:12px 0">
        <button type="button" class="btn btn-primary btn-sm">Send pop-up to this player</button>
        <h3 class="me-sheet-sub">Action restrictions</h3>
        <p class="hint">Lock only the actions you need. Players see your reason under the blocked button.</p>
        <div data-locks>Loading restrictions…</div></section>`;
      const name=[p.full_name||p.username,p.phone||id].filter(Boolean).join(" · ");
      root.querySelector("button").onclick=()=>compose(id,name,api,sheet);
      const list=root.querySelector("[data-locks]"),url="/users/"+encodeURIComponent(id)+"/locks";
      const r=await api(url);
      if(!r.ok){list.textContent="Unable to load restrictions. Reopen this player to retry.";return;}
      list.replaceChildren();
      for(const [action,title] of Object.entries({stake:"Staking",deposit:"Deposits",withdraw:"Withdrawals"})){
        const row=document.createElement("div");
        row.style.cssText="border-top:1px solid #44454d;padding:12px 0";
        row.innerHTML=`<label style="display:flex;gap:10px;align-items:center;font-weight:600"><input type="checkbox" style="width:19px;height:19px">Lock ${title.toLowerCase()}</label>
          <div><textarea rows="2" maxlength="240" aria-label="${title} restriction reason" style="${field}" placeholder="Reason visible to the player"></textarea></div>
          <button class="btn btn-ghost btn-sm" type="button">Save ${title.toLowerCase()}</button>
          <span role="status" style="margin-left:8px"></span>`;
        const box=row.querySelector("input"),reason=row.querySelector("textarea"),save=row.querySelector("button"),status=row.querySelector("span");
        reason.value=r.data.locks[action]||"";
        box.checked=!!reason.value;
        const sync=()=>{reason.parentElement.hidden=!box.checked;status.textContent="";};
        box.onchange=sync;sync();
        status.textContent=box.checked?"Locked":"Allowed";
        reason.oninput=()=>{status.textContent="";};
        save.onclick=async()=>{
          if(box.checked&&!reason.value.trim()){status.textContent="Enter a reason.";reason.focus();return;}
          if(!confirm((box.checked?"Lock ":"Unlock ")+title.toLowerCase()+" for "+name+"?"))return;
          save.disabled=box.disabled=reason.disabled=true;
          const result=await api(url,{action,locked:box.checked,reason:box.checked?reason.value.trim():""});
          save.disabled=box.disabled=reason.disabled=false;
          status.textContent=result.ok?(box.checked?"Saved · Locked":"Saved · Allowed"):(result.data?.message||"Save failed");
          if(result.ok&&!box.checked)reason.value="";
        };
        list.append(row);
      }
    }
  };
})();
