// The full-resolution PNG is also the on-screen preview.
window.previewWinTicket=async function(ticket,demo,total,date){
  const modal=document.createElement("dialog");
  modal.id="winRemix";
  modal.setAttribute("aria-label","Share ticket");
  modal.innerHTML=`<button class="wrClose" aria-label="Close preview">&times;</button>
    <div class="wrPaper">Preparing ticket...</div>
    <footer><div role="status"></div><nav></nav></footer>`;
  const paper=modal.querySelector(".wrPaper"),status=modal.querySelector("[role=status]");
  let src;
  modal.querySelector("button").onclick=()=>modal.close();
  modal.onclose=()=>{if(src)URL.revokeObjectURL(src);modal.remove();};
  document.body.append(modal);
  modal.showModal();
  try{
    const [cup,logo,mark]=await Promise.all(["win-cup.png","winb-wordmark.svg","winb-mark.svg"].map(async path=>{
      const img=new Image();
      img.src="assets/img/"+path;
      try{await img.decode();return img;}catch{return null;}
    }));
    if(!modal.open)return;
    const canvas=document.createElement("canvas");
    canvas.width=900;
    canvas.height=Math.max(1180,665+ticket.legs.length*150);
    const c=canvas.getContext("2d"),gold="#ffca40",ink="#1a1c26",white="#fff";
    const box=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
    function label(text,x,y,size,color=white,bold=true,width=830,right=false){
      c.font=(bold?"700 ":"400 ")+size+"px Arial,sans-serif";
      c.fillStyle=color;c.textAlign=right?"right":"left";
      c.fillText(String(text),x,y,width);
    }
    const number=v=>Number(v).toLocaleString("en-GH",{minimumFractionDigits:2,maximumFractionDigits:2});
    const open=ticket.status==="OPEN",win=ticket.status==="WIN";
    const state=({WIN:"I just won on Football",OPEN:"Potential football return",LOST:"Football  /  Lost",CASHED_OUT:"Football  /  Cashed out",VOID:"Football  /  Void"})[ticket.status]||"Football ticket";
    const caption=(demo?"DEMO  /  ":ticket.practice?"PRACTICE  /  ":"")+state;
    const value=(ticket.practice?"Credits ":"GHS ")+number(open?ticket.potential:ticket.payout);
    box(0,0,900,canvas.height,"#fbfbfc");
    c.save();
    c.beginPath();c.rect(0,650,900,canvas.height-650);c.clip();
    c.globalAlpha=.09;c.filter="blur(3px)";
    if(cup)c.drawImage(cup,425,canvas.height-520,530,530);
    else if(mark)c.drawImage(mark,490,canvas.height-425,370,370);
    c.restore();
    const bg=c.createLinearGradient(0,0,890,580);
    bg.addColorStop(0,"#393342");bg.addColorStop(.55,ink);bg.addColorStop(1,"#101117");
    box(0,0,900,585,bg);
    box(0,0,900,125,"#101117");box(0,120,900,5,gold);
    if(mark)c.drawImage(mark,32,26,70,70);
    if(logo)c.drawImage(logo,122,35,330,50);else label("WINBCASINO",120,78,42,gold);
    label(date,865,73,29,white,false,365,true);
    const glow=c.createRadialGradient(155,265,0,155,265,170);
    glow.addColorStop(0,"#ffbd3155");glow.addColorStop(1,"#ffbd3100");box(0,126,335,292,glow);
    if(win&&cup)c.drawImage(cup,27,138,255,255);
    else if(mark)c.drawImage(mark,78,188,152,152);
    label(caption,306,225,38,white,true,550);
    label(value,306,321,70,gold,true,550);
    box(115,404,670,145,"#ffffff19");box(115,545,670,4,gold);
    label("Total odds",142,460,32,white,false);label(total,758,460,39,white,true,350,true);
    label("Total stake",142,518,32,white,false);label(number(ticket.stake),758,518,35,white,false,350,true);
    box(0,585,900,72,"#ffe7a4");label("Selections",43,634,36,ink);
    label(String(ticket.legs.length),854,634,34,ink,true,90,true);
    ticket.legs.forEach((l,i)=>{
      const y=657+i*150;
      label("\u26bd",40,y+59,37,ink);
      label(l.key+"  |  "+l.name,102,y+60,39,ink,true,568);
      label(Number(l.odds).toFixed(2),855,y+60,39,ink,true,180,true);
      label(l.match,45,y+115,34,"#404350",false,805);
      box(44,y+148,812,2,"#1d23331c");
    });
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
    if(!blob||!modal.open)throw Error();
    const file=new File([blob],"WinB-football.png",{type:"image/png"});
    src=URL.createObjectURL(blob);
    const image=new Image();
    image.src=src;
    image.alt=[caption,value,date,"Total odds "+total,"Stake "+number(ticket.stake),...ticket.legs.map(l=>l.match+" "+l.key+" "+l.name+" @ "+l.odds)].join(". ");
    paper.replaceChildren(image);
    const link=new URL("sports.html",location.href).href;
    const text=caption+" - "+value+" | WINBCASINO";
    const share=async()=>{
      if(navigator.canShare?.({files:[file]}))return navigator.share({files:[file]});
      if(navigator.share)return navigator.share({text,url:link});
      await navigator.clipboard.writeText(text+" "+link);
      status.textContent="Summary copied";
    };
    const action=(name,symbol,color,run)=>{
      const btn=document.createElement("button");
      btn.innerHTML='<span style="background:'+color+'">'+symbol+'</span>'+name;
      btn.onclick=async()=>{try{await run();}catch(e){if(e.name!=="AbortError")status.textContent="Press and hold the ticket to save or share it.";}};
      modal.querySelector("nav").append(btn);
    };
    action("Save image","&#8595;",gold,()=>{
      if(navigator.canShare?.({files:[file]})&&matchMedia("(pointer:coarse)").matches)return navigator.share({files:[file]});
      const a=document.createElement("a");a.href=src;a.download=file.name;a.click();
    });
    action("Copy link","&#128279;","#393b48",async()=>{
      try{await navigator.clipboard.writeText(link);status.textContent="WinB Sports link copied";}catch{window.prompt("WinB Sports link",link);}
    });
    const u=encodeURIComponent(link),msg=encodeURIComponent(text);
    const visit=url=>()=>window.open(url,"_blank","noopener,noreferrer");
    action("X","&#120143;","#050506",visit("https://twitter.com/intent/tweet?text="+msg+"&url="+u));
    action("Telegram","&#10148;","#168acf",visit("https://t.me/share/url?url="+u+"&text="+msg));
    action("WhatsApp","&#9742;","#128c58",visit("https://wa.me/?text="+msg+"%20"+u));
    action("Facebook","f","#2959ba",visit("https://www.facebook.com/sharer/sharer.php?u="+u));
    action("Share ticket","&#8599;","#484b59",share);
    const shareButton=modal.querySelector("nav").lastElementChild;
    shareButton.className="wrShare";
    modal.querySelector("footer").prepend(shareButton);
    status.textContent="Links open WinB Sports";
  }catch{paper.textContent="Could not prepare the ticket. Close and try again.";}
};