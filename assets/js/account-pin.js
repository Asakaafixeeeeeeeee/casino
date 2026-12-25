(()=>{
 "use strict";
 const U=window.VBUtil;
 let pending;
 function promptPin(session,canEnroll){
   return new Promise(resolve=>{
     const dialog=document.createElement("dialog");
     dialog.style.cssText="width:min(410px,92vw);max-height:90dvh;margin:auto;border:1px solid #45464f;border-radius:20px;background:#181a20;color:white;padding:24px;box-shadow:0 12px 80px #000a";
     dialog.setAttribute("aria-labelledby","pinTitle");
     dialog.innerHTML=`<style>dialog:has(#pinTitle)::backdrop{background:#000b}#pinForm{display:grid;gap:14px}#pinForm p{color:#d0d2db;line-height:1.45;margin:0}#pinForm button{min-height:48px;width:100%}</style>
       <form id="pinForm"><h2 id="pinTitle">Set your WinB account PIN</h2>
       <p id="pinInfo"></p>
       <input type="password" inputmode="numeric" autocomplete="off" aria-label="Four-digit account PIN" maxlength="4" pattern="[0-9]{4}" required
        style="width:100%;text-align:center;letter-spacing:12px;font-size:26px;padding:14px;color:white;background:#101116;border:1px solid #696c76;border-radius:12px">
       <p role="alert" style="color:#ffd068"></p>
       <button class="btn btn-primary" type="submit">Continue</button>
       <button class="btn btn-ghost" type="button">Later</button></form>`;
     document.body.append(dialog);
     const form=dialog.querySelector("form"),input=form.querySelector("input"),title=form.querySelector("h2"),info=form.querySelector("p"),error=form.querySelector("[role=alert]");
     const [yes,back]=form.querySelectorAll("button");
     let stage;
     function edit(){
       stage="edit";title.textContent="Set your WinB account PIN";
       info.textContent="Choose four digits for account changes. Never enter your mobile money PIN here.";
       input.hidden=false;input.disabled=false;input.value="";yes.textContent="Continue";back.textContent="Later";input.focus();
     }
     function close(){
       if(stage!=="saved")try{sessionStorage.setItem("winb.deferPin",session.phone);}catch{}
       input.value="";dialog.close();dialog.remove();resolve(stage==="saved");}
     dialog.oncancel=e=>{e.preventDefault();if(!yes.disabled)close();};
     back.onclick=()=>stage==="confirm"?edit():close();
     form.onsubmit=async e=>{
       e.preventDefault();
       if(yes.disabled)return;
       if(U.session.get()?.token!==session.token||stage==="saved")return close();
       if(stage==="login"){U.session.logout();location.assign("register.html#login");return;}
       if(stage==="edit"){
         if(!/^[0-9]{4}$/.test(input.value))return;
         stage="confirm";input.hidden=input.disabled=true;error.textContent="";
         title.textContent="Are you sure you can remember your PIN?";
         info.textContent="You will need these four digits to confirm account changes.";
         yes.textContent="Yes";back.textContent="Let me check again";back.focus();return;
       }
       yes.disabled=back.disabled=true;
       const result=await U.api("/api/me/pin",{body:{pin:input.value},timeout:15000});
       input.value="";yes.disabled=back.disabled=false;
       if(U.session.get()?.token!==session.token)return close();
       if(result.status===409){stage="saved";return close();}
       if(!result.ok){edit();error.textContent=result.data.error||"Unable to save PIN.";return;}
       stage="saved";title.textContent="Account PIN saved";
       info.textContent="Use your WinB PIN to change your withdrawal MoMo name or confirm a password change. Keep it private. Sign in with your password as usual.";
       yes.textContent="Got it";back.hidden=true;yes.focus();
     };
     dialog.showModal();
     if(canEnroll)edit();
     else{
       stage="login";input.hidden=input.disabled=true;
       info.textContent="For your security, sign in again once to set up your PIN.";
       yes.textContent="Sign in again";
     }
   });
 }
 window.ensureAccountPin=()=>{
   const session=U.session.get();
   if(!session?.token)return Promise.resolve(false);
   if(!pending)pending=U.api("/api/me",{timeout:8000}).then(r=>{
     if(!r.ok||U.session.get()?.token!==session.token)return false;
     if(r.data.pin_set===false)return promptPin(session,r.data.can_enroll);
     return r.data.pin_set===true;
   }).finally(()=>{pending=null;});
   return pending;
 };
 let deferred=false;
 try{deferred=sessionStorage.getItem("winb.deferPin")===U.session.get()?.phone;}catch{}
 if(!deferred&&!location.pathname.endsWith("register.html"))window.ensureAccountPin();
})();