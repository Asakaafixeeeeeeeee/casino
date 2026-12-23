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
  let saved=20,selected=20,changed=false;
  function paint(button,i){
    button.classList.add("avatarPhoto");
    button.style.backgroundPosition=(i%4*100/3)+"% "+Math.floor(i/4)*20+"%";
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
    if(r.ok&&!save.disabled&&Number.isInteger(value)&&names[value]){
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
    save.disabled=true;grid.inert=true;status.textContent="Saving...";
    try{
      const r=await U.paymentApi(path,{body:{avatar}});
      if(!r.ok||r.data?.avatar!==avatar)throw Error();
      paint(profile,saved=avatar);
      dialog.close();
    }catch{status.textContent="Could not save your avatar. Please try again.";}
    save.disabled=false;grid.inert=false;
  };
})();
