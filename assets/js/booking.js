"use strict";
window.sportsBookings=function({api,esc,read,apply}){
  const $=id=>document.getElementById(id);
  const hub=$("codeHub"), notice=$("notice");
  const valid=c=>/^[A-Z0-9]{6}$/.test(c);
  const session=window.VBUtil.session.get();
  const storage="sports-codes-v1:"+(session?.user?.id||session?.id||session?.phone||"guest");
  let history=[];
  try{history=JSON.parse(localStorage.getItem(storage)||"[]").filter(x=>valid(x.code)).slice(0,20);}catch{}
  hub.innerHTML=`
    <div class="codeTabs"><button>Code Hub</button><button>My Pins</button><button>Recent Codes</button></div>
    <div id="codeList"></div>
    <form id="loadCode"><label for="bookingCode">Enter booking code</label>
    <div><input id="bookingCode" placeholder="CV4V4R" autocapitalize="characters" autocomplete="off" maxlength="6" required>
    <button disabled>Load</button></div></form>`;
  const tabs=[...hub.querySelectorAll(".codeTabs button")];
  const input=$("bookingCode"), submit=$("loadCode").querySelector("button");
  let tab=0, loading=false;
  function list(){
    tabs.forEach((b,i)=>b.setAttribute("aria-pressed",String(i===tab)));
    const entries=history.filter(h=>tab!==1||h.pin).slice(0,tab?20:2);
    $("codeList").innerHTML=entries.map(h=>`<div class="codeRow">
      <button data-load="${h.code}"><b>${h.code}</b> · ${esc(h.count)} picks<br>${esc(h.match)}</button>
      <button data-pin="${h.code}" aria-label="Pin ${h.code}" aria-pressed="${!!h.pin}">${h.pin?"★":"☆"}</button></div>`).join("")||
      '<p>'+["Select odds and tap Book Bet to create a code, or load one below.","Tap the star beside a code to pin it.","Your booked and loaded codes will appear here."][tab]+'</p>';
    try{localStorage.setItem(storage,JSON.stringify(history));}catch{}
  }
  tabs.forEach((b,i)=>b.onclick=()=>{tab=i;list();});
  $("codeList").onclick=e=>{
    const d=e.target.closest("button")?.dataset;
    if(d?.load)load(d.load);
    if(d?.pin){const h=history.find(h=>h.code===d.pin);h.pin=!h.pin;list();}
  };
  list();
  function remember({code,selections}){
    const pin=history.find(h=>h.code===code)?.pin;
    history=[{code,pin,count:selections.length,match:selections[0].match},...history.filter(h=>h.code!==code)].slice(0,20);
    list();
  }
  input.oninput=()=>{input.value=input.value.trim().toUpperCase();submit.disabled=loading||!valid(input.value);};
  $("loadCode").onsubmit=e=>{e.preventDefault();load(input.value);};
  async function load(code){
    if(loading||!valid(code))return;
    loading=true;submit.disabled=true;notice.textContent="Checking selections…";
    try{
      const {ok,data}=await api("/bookings/"+code);
      if(!ok){notice.textContent=data?.message||"Could not load booking. Try again.";return;}
      if(!apply(data.selections)){notice.textContent="Clear your current picks before loading a code.";return;}
      remember(data);
      const changed=data.selections.some((p,i)=>p.odds!==data.original[i].odds||p.score!==data.original[i].score);
      notice.textContent=(changed?"Odds or scores changed. Review the latest selections. ":"Code "+code+" loaded. ")+"Enter your own stake.";
      input.value="";
    }catch{notice.textContent="Could not load booking. Try again.";}
    finally{loading=false;input.oninput();}
  }

  const dialog=document.createElement("dialog");
  dialog.id="bookDialog";
  dialog.innerHTML=`<button id="closeBook" aria-label="Close">×</button>
    <small>Booking code</small><div class="bookHeading"><strong id="ticketCode"></strong><button id="copyCode">Copy code</button></div>
    <div class="bookPreview"><img id="ticketImage" alt="Booking ticket"></div>
    <div class="bookTools"><button id="saveBook">Save Image</button><button id="copyLink">Copy Link</button><button id="shareBook">Share</button></div>
    <div id="bookStatus" role="status"></div>`;
  document.body.append(dialog);
  $("closeBook").onclick=()=>dialog.close();
  const status=$("bookStatus");
  async function copy(value){
    try{await navigator.clipboard.writeText(value);status.textContent="Copied";}
    catch{window.prompt("Copy this text",value);}
  }
  function preview(data,stake,placed=false){
    const {code}=data;
    const url=new URL(location.pathname,location.origin);
    url.searchParams.set("code",code);
    const image=$("ticketImage");
    image.src=ticket(data,stake);
    $("ticketCode").textContent=code;
    status.textContent=placed?"Share selections only. Your bet was accepted.":"Booking only · No bet placed";
    $("copyCode").onclick=()=>copy(code);
    $("copyLink").onclick=()=>copy(url.href);
    $("shareBook").onclick=async()=>{
      if(!navigator.share)return copy(url.href);
      try{await navigator.share({text:"WINBCASINO booking "+code,url:url.href});}
      catch(e){if(e.name!=="AbortError")await copy(url.href);}
    };
    $("saveBook").onclick=async()=>{
      const name="WINBCASINO-"+code+".png";
      if(navigator.canShare){
        const bytes=Uint8Array.from(atob(image.src.split(",")[1]),c=>c.charCodeAt(0));
        const files=[new File([bytes],name,{type:"image/png"})];
        if(navigator.canShare({files})){
          try{await navigator.share({files});return;}catch(e){if(e.name==="AbortError")return;}
        }
      }
      const a=document.createElement("a");
      a.download=name;a.href=image.src;a.click();
      status.textContent="You can also press and hold the ticket to save it.";
    };
    dialog.showModal();
    dialog.querySelector(".bookPreview").scrollTop=0;
  }
  let booking=false;
  $("bookBet").onclick=async()=>{
    if(booking||!read().length)return;
    if(!window.VBUtil.session.get()){notice.textContent="Sign in to book your picks.";return;}
    const picks=read().map(p=>({id:p.id,odds:Number(p.odds)}));
    const stake=$("stake").validity.valid&&Number($("stake").value)||100;
    booking=true;notice.textContent="Creating booking…";
    try{
      const {ok,data}=await api("/bookings",{picks});
      if(!ok){notice.textContent=data?.message||"Could not book these picks.";return;}
      remember(data);notice.textContent="Booked as "+data.code+". No bet placed.";
      preview(data,stake);
    }catch{notice.textContent="Could not open the ticket. Check Recent Codes.";}
    finally{booking=false;}
  };
  let linked=new URLSearchParams(location.search).get("code")?.toUpperCase();
  return {remember,preview,ready(){
    if(!linked)return;
    const c=linked;linked=null;
    $("inlineSlip").click();
    input.value=c;input.oninput();
    if(valid(c))load(c);else notice.textContent="Enter a six-character booking code.";
  }};

  function ticket({code,createdAt,selections},stake){
    const canvas=document.createElement("canvas");
    canvas.width=900;canvas.height=642+selections.length*168;
    const ctx=canvas.getContext("2d");
    const gold="#ffca32",dark="#101115",white="#fafafa";
    function box(x,y,w,h,color){ctx.fillStyle=color;ctx.fillRect(x,y,w,h);}
    function label(value,x,y,size,color=dark,align="left",weight=600,max=800){
      ctx.fillStyle=color;ctx.textAlign=align;ctx.font=weight+" "+size+"px Arial, sans-serif";
      ctx.fillText(value,x,y,max);
    }
    const odds=selections.reduce((v,p)=>v*p.odds,1);
    box(0,0,900,canvas.height,dark);box(0,0,900,104,gold);
    label("WINBCASINO",36,67,46,dark,"left",900);
    label("Ghana  /  Betslip",864,42,26,dark,"right");
    label(new Date(createdAt).toLocaleString("en-GB",{timeZone:"Africa/Accra",dateStyle:"short",timeStyle:"short"})+" GMT",864,77,22,dark,"right",400);
    label("BOOKING CODE",450,163,24,white,"center");
    label(code,450,259,96,gold,"center",900);
    box(150,294,600,74,"#25262c");
    label("Total odds",172,342,30,white);
    label(odds.toFixed(2),728,344,38,gold,"right",700,360);
    box(32,398,836,canvas.height-466,white);
    for(const [title,y] of [["Example bet",398],["Selections  /  "+selections.length,555]]){
      box(32,y,836,52,"#ffedb7");label(title,58,y+36,27);
    }
    label("Stake",58,491,28);label("Potential return",58,533,28);
    label("GHS "+stake.toFixed(2),842,491,28,dark,"right",500,505);
    label("GHS "+(stake*odds).toFixed(2),842,533,28,dark,"right",500,505);
    selections.forEach((p,i)=>{
      const y=607+i*168;
      box(56,y,788,2,"#ddd");
      label(p.name,58,y+48,33,dark,"left",700,580);
      label(p.odds.toFixed(2),842,y+48,33,dark,"right");
      label(p.match+(p.score?"  •  "+p.score:""),58,y+96,30,dark,"left",400,780);
      label(p.key,58,y+137,26,"#595c66","left",500,780);
    });
    label("Booking only  •  Odds may change  •  No bet placed",450,canvas.height-25,23,white,"center",400);
    return canvas.toDataURL("image/png");
  }
};
