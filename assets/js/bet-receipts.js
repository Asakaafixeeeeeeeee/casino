window.betReceipts=({api,ghs,esc,restore,openBets,bookings,refresh})=>{
  const dialog=document.createElement("dialog");
  dialog.id="betReceipt";
  dialog.setAttribute("aria-label","Bet details");
  document.body.append(dialog);
  let busy=false;
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  const button=(id,label)=>`<button type="button" id="${id}">${label}</button>`;
  const find=id=>dialog.querySelector("#"+id);
  function draw(title,body,actions){
    dialog.innerHTML=`<header><h2>${title}</h2>${busy?"":'<button aria-label="Close" id="receiptClose">&times;</button>'}</header>${body}<p role="status"></p><footer>${actions}</footer>`;
    if(!busy)find("receiptClose").onclick=()=>dialog.close();
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
  }
  const sums=(stake,total)=>`<p>Total stake <b>${ghs(stake)}</b></p><p>Potential win <b>${ghs(total)}</b></p>`;
  const ok=()=>button("receiptOK","OK");
  function bind(lines){
    if(find("receiptOK"))find("receiptOK").onclick=()=>dialog.close();
    if(find("again"))find("again").onclick=()=>{
      const error=restore(lines);
      if(error)dialog.querySelector('[role=status]').textContent=error;
      else dialog.close();
    };
  }
  return {
    placed(lines,stake,bet){
      const games=window.VB.games.filter(g=>g.real&&g.thumb&&g.page).slice(0,8);
      draw('<i>&#10003;</i> Bet successful',sums(bet.stake??stake,bet.potential??lines.reduce((v,m)=>v*Number(m.odds),stake))+
        `<p id="receiptCode">Creating booking code&hellip;</p><p>Rewards <a href="promotions.html">View</a></p><p>Open bets ${button("receiptView","View")}</p>
        <details open><summary>Featured games</summary><section>${games.map(g=>`<a href="${esc(g.page)}"><img src="${esc(g.thumb)}" alt="">${esc(g.name)}</a>`).join("")}</section></details><details id="receiptLines" hidden><summary>Football booking code</summary></details>`,
        button("again","Rebet")+ok());
      bind(lines);
      find("receiptView").onclick=()=>{dialog.close();openBets();};
      const row=find("receiptCode");
      api("/bookings",{picks:lines.map(({id,odds})=>({id,odds:Number(odds)}))}).then(r=>{
        if(!r.ok||!r.data?.code)throw Error();
        bookings.remember(r.data);
        row.innerHTML=`Booking code <strong>${esc(r.data.code)}</strong> ${button("receiptShare","Share")}`;
        const detail=dialog.querySelector("#receiptLines");
        if(row.isConnected && detail){
          detail.hidden=false;
          detail.open=true;
          detail.insertAdjacentHTML("beforeend",`<p><strong>${esc(r.data.code)}</strong>${button("receiptCopy","Copy code")}</p>`+
            lines.map(l=>`<p><span>${esc(l.match)}<br>${esc(l.key)} &middot; ${esc(l.name)}</span><b>${Number(l.odds).toFixed(2)}</b></p>`).join(""));
          find("receiptCopy").onclick=async e=>{
            const target=e.currentTarget;
            try{await navigator.clipboard.writeText(r.data.code);target.textContent="Copied";}
            catch{window.prompt("Copy code",r.data.code);}
          };
        }
        row.querySelector("button").onclick=()=>bookings.preview(r.data,stake,true);
      }).catch(()=>row.textContent="Booking code unavailable. Your bet was accepted.");
    },
    cash(ticket,amount){
      if(dialog.open||busy||!ticket||ticket.practice||!(amount>0))return;
      const pending=ticket.legs.filter(l=>l.status==="SCHEDULED"&&!l.result);
      draw("Cashout now",sums(ticket.stake,ticket.potential)+
        `<article>Full cashout<strong>${ghs(amount)}</strong>This closes the entire bet.</article>`,
        button("confirmCash","Confirm "+ghs(amount)));
      find("confirmCash").onclick=async()=>{
        if(busy)return;
        busy=true;
        draw("Processing cashout",'<article><span class="cashSpin"></span>Waiting for confirmation&hellip;</article>',"");
        const [r]=await Promise.all([api("/bets/"+ticket.id+"/cashout",{amount}).catch(()=>null),new Promise(resolve=>setTimeout(resolve,3000))]);
        busy=false;
        if(r?.ok&&Number(r.data?.payout)>0){
          draw('<i>&#10003;</i> Cashout successful',`<article><strong>${ghs(r.data.payout)}</strong>Credited to your WinB balance</article>`,
            (pending.length?button("again","Rebet remaining matches"):"")+ok());
          bind(pending);
          window.VBUtil.refreshBalance();
        }else{
          draw("Cashout unconfirmed",`<p>${esc(r?.data?.message||"Check Open Bets and Bet History before retrying.")}</p>`,ok());
          bind([]);
        }
        refresh();
      };
    }
  };
};
