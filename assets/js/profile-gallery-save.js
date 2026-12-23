(() => {
  const U=window.VBUtil, profile=document.getElementById("meAvatar");
  if(!profile||!U.session.get())return;
  const names=["Sunset rest","Track sprint","Long jump","Autumn run","Red sprint","Sunset kick","Dunk","Track shoes",
    "Boxing","Beach kick","Header","Goalkeeper","Bicycle kick","Beach football","Keep ups","Cycling",
    "Reflection","Chalk","Relay","Roller coaster","Football on grass","Cheetah","Forest road","Light trails"];
  const dialog=document.createElement("dialog");
  dialog.id="avatarPicker";
  dialog.setAttribute("aria-labelledby","avatarTitle");
  dialog.innerHTML=`<div class="avatarHead"><h2 id="avatarTitle">Avatar gallery</h2><button aria-label="Close gallery">&times;</button></div>
    <div class="avatarGrid"></div><p role="status"></p><button class="avatarSave">Save</button>`;
  document.body.append(dialog);
  const grid=dialog.querySelector(".avatarGrid"),save=dialog.querySelector(".avatarSave"),status=dialog.querySelector("p");
  let saved=20,selected=20,changed=false,submitted=false;
  function paint(button,i){
    button.classList.add("avatarPhoto");
    button.style.backgroundPosition=(i%4*100/3)+"% "+Math.floor(i/4)*20+"%";
    if(button===profile)profile.closest(".me-hero").style.setProperty("--portrait",button.style.backgroundPosition);
  }
  function choose(i){
    selected=i;
    Array.from(grid.children).forEach((b,k)=>b.setAttribute("aria-pressed",String(k===i)));
  }
  names.forEach((name,i)=>{
    const b=document.createElement("button");
    b.setAttribute("aria-label",name);
    b.onclick=()=>{changed=true;choose(i);};
    paint(b,i);
    grid.append(b);
  });
  profile.textContent="";
  paint(profile,saved);
  const path="/api/user/avatar";
  U.paymentApi(path).then(r=>{
    const value=r.data?.avatar;
    if(r.ok&&!submitted&&Number.isInteger(value)&&names[value]){
      paint(profile,saved=value);
      if(dialog.open&&!changed)choose(value);
    }
  });
  profile.onclick=()=>{
    changed=false;choose(saved);status.textContent="";
    dialog.showModal();
  };
  dialog.querySelector(".avatarHead button").onclick=()=>dialog.close();
  save.onclick=async()=>{
    const avatar=selected;
    submitted=true;save.disabled=true;grid.inert=true;status.textContent="Saving...";
    try{
      const r=await U.paymentApi(path,{body:{avatar,idempotency_key:"avatar:"+crypto.randomUUID()}});
      if(!r.ok||Number(r.data?.avatar)!==avatar){status.textContent=r.status===401?"Sign in again to save your avatar.":r.status===0?"Check your connection and retry.":"Save failed ("+r.status+"). Please retry.";return;}
      paint(profile,saved=avatar);
      dialog.close();
    }catch{status.textContent="Could not save your avatar. Please try again.";}
    finally{save.disabled=false;grid.inert=false;}
  };
})();
