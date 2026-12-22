window.matchSlip=function(read){
  const $=id=>document.getElementById(id);
  const match=$("pendingDetails"), slip=$("slip"), stake=$("stake");
  const home=document.createComment("betslip");
  slip.before(home);
  const sheet=document.createElement("dialog");
  sheet.id="matchSheet";
  sheet.setAttribute("aria-label","Betslip");
  document.body.append(sheet);
  const mini=document.createElement("div");
  mini.id="matchSlip";
  mini.innerHTML=`<button id="matchTicket" aria-label="Open betslip" aria-haspopup="dialog">
    <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 2l3 2 4-2 4 2 3-2v20l-3-2-4 2-4-2-3 2zM8 8h8M8 12h8M8 16h5"/></svg>
    <b aria-live="polite">0</b></button>
    <div id="quickSlip">
      <button id="quickHide" aria-label="Collapse betslip">⌄</button>
      <button id="quickRemove" aria-label="Remove latest selection">×</button>
      <button id="quickOpen" aria-haspopup="dialog"><strong></strong><span></span></button>
      <label>GHS <input id="quickStake" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="Stake"></label>
      <button id="quickWin"></button><button id="quickPlace">Place Bet</button>
    </div>`;
  const el=id=>mini.querySelector("#"+id);
  const quick=el("quickStake");
  let collapsed=false,last="";
  function paint(){
    const picks=read(),p=picks.at(-1);
    if(last!==p?.id)collapsed=false;
    last=p?.id;
    const compact=!p||collapsed;
    el("matchTicket").hidden=!compact;
    el("matchTicket").querySelector("b").textContent=picks.length;
    el("quickSlip").hidden=compact;
    match.classList.toggle("withQuickSlip",!compact&&mini.isConnected);
    if(!p)return;
    const total=picks.reduce((a,line)=>a*Number(line.odds),1);
    const title=picks.length>1?picks.length+" picks · "+total.toFixed(2):p.name+" · "+p.key+" @ "+total.toFixed(2);
    el("quickOpen").querySelector("strong").textContent=title;
    el("quickOpen").querySelector("span").textContent=p.match;
    if(quick.value!==stake.value)quick.value=stake.value;
    quick.disabled=stake.disabled;
    el("quickRemove").disabled=stake.disabled;
    el("quickWin").textContent="Pot. win · "+(total*Number(stake.value)).toFixed(2);
    el("quickPlace").disabled=$("place").disabled;
    el("quickPlace").textContent=$("place").textContent;
  }
  function expand(){
    if(sheet.open)return;
    sheet.append(slip);
    slip.classList.add("visible");
    sheet.showModal();
    slip.scrollTop=0;
  }
  function restore(){
    if(sheet.open)return;
    slip.classList.remove("visible");
    home.after(slip);
    paint();
  }
  sheet.onclose=restore;
  sheet.onclick=e=>{if(e.target===sheet)sheet.close();};
  match.addEventListener("close",()=>{if(sheet.open)sheet.close();});
  match.addEventListener("markets-ready",e=>{
    if(e.detail)match.append(mini);
    paint();
  });
  for(const id of ["matchTicket","quickOpen","quickWin"])el(id).onclick=expand;
  el("quickHide").onclick=()=>{collapsed=true;paint();};
  el("quickRemove").onclick=()=>$("picks").querySelectorAll("[data-remove]")[read().length-1]?.click();
  quick.oninput=()=>{stake.value=quick.value;stake.dispatchEvent(new Event("input"));};
  el("quickPlace").onclick=()=>{expand();$("place").click();};
  return {paint,expand,close:()=>{if(sheet.open)sheet.close();}};
};
