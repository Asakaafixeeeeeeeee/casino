import webpush from "web-push";
import type {Pool} from "pg";
import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from "node:crypto";

let publicKey:string|null=null;
export const pushPublicKey=()=>publicKey;
export async function initPush(db:Pool){
  let pub=process.env.VAPID_PUBLIC_KEY?.trim(),priv=process.env.VAPID_PRIVATE_KEY?.trim();
  if(!pub&&!priv){
    // Keep the same identity across restarts even when Render has no VAPID settings.
    const secret=process.env.ACCOUNTS_INTERNAL_SECRET;
    if(!secret||secret.length<16)throw Error("Missing push configuration");
    const key=Buffer.from(hkdfSync("sha256",secret,"winb-push","vapid-storage-v1",32));
    const pair=webpush.generateVAPIDKeys(),iv=randomBytes(12);
    const cipher=createCipheriv("aes-256-gcm",key,iv);
    const encrypted=Buffer.concat([iv,cipher.update(pair.privateKey),cipher.final(),cipher.getAuthTag()]);
    await db.query("INSERT INTO push_identity VALUES(true,$1,$2) ON CONFLICT DO NOTHING",[pair.publicKey,encrypted.toString("base64")]);
    const saved=(await db.query("SELECT public_key,private_key FROM push_identity WHERE singleton")).rows[0];
    const bytes=Buffer.from(saved.private_key,"base64");
    const decoder=createDecipheriv("aes-256-gcm",key,bytes.subarray(0,12));
    decoder.setAuthTag(bytes.subarray(-16));
    priv=Buffer.concat([decoder.update(bytes.subarray(12,-16)),decoder.final()]).toString();
    pub=saved.public_key;
  }
  if(!pub||!priv)throw Error("Incomplete push configuration");
  webpush.setVapidDetails(process.env.VAPID_SUBJECT?.trim()||"mailto:support@winbcasino.com",pub,priv);
  publicKey=pub;
}

type Device={id:string;endpoint:string;p256dh:string;auth:string};
type Payload={title:string;body:string;url:string;tag?:string};
function allowed(endpoint:string){
  try{
    const u=new URL(endpoint);
    return u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&
      /^(fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/i.test(u.hostname);
  }catch{return false;}
}

export async function sendDevice(db:Pool,r:Device,payload:Payload,ttl:number){
  if(!publicKey||!allowed(r.endpoint))return false;
  try{
    await webpush.sendNotification({endpoint:r.endpoint,keys:{p256dh:r.p256dh,auth:r.auth}},JSON.stringify(payload),{TTL:ttl,timeout:8000});
    await db.query("UPDATE push_subscriptions SET last_ok_at=now() WHERE id=$1",[r.id]);
    return true;
  }catch(e){
    const status=(e as {statusCode?:number}).statusCode;
    if(status===404||status===410)await db.query("DELETE FROM push_subscriptions WHERE id=$1",[r.id]);
    return false;
  }
}

export async function savePushSubscription(db:Pool,userId:string,sub:unknown){
  const s=sub as {endpoint?:string;keys?:{p256dh?:string;auth?:string};sports?:boolean;promotions?:boolean};
  const endpoint=s?.endpoint||"",p256dh=s?.keys?.p256dh||"",auth=s?.keys?.auth||"";
  if(!publicKey||typeof endpoint!=="string"||!allowed(endpoint)||endpoint.length>1000||
    typeof p256dh!=="string"||typeof auth!=="string"||!p256dh||!auth)return false;
  const sports=s.sports===true;
  const device=(await db.query(`INSERT INTO push_subscriptions AS p(user_id,endpoint,p256dh,auth,promotions)
    VALUES ($1,$2,$3,$4,false) ON CONFLICT(endpoint) DO UPDATE SET user_id=$1,p256dh=$3,auth=$4,
    promotions=CASE WHEN p.user_id=$1 THEN p.promotions ELSE false END RETURNING *`,[userId,endpoint,p256dh,auth])).rows[0];
  if(sports){
    const ok=await sendDevice(db,device,{title:"WINBCASINO Sports",body:"Match alerts are connected. Manage reminders in Sports > Alerts.",url:"/sports.html",tag:"sports-confirmation"},120);
    if(!ok)return false;
    await db.query("UPDATE push_subscriptions SET promotions=$3 WHERE id=$1 AND user_id=$2",[device.id,userId,s.promotions===true]);
  }
  return true;
}

export async function removePushSubscription(db:Pool,userId:string,endpoint:unknown){
  if(typeof endpoint==="string")await db.query("DELETE FROM push_subscriptions WHERE user_id=$1 AND endpoint=$2",[userId,endpoint]);
}

export async function notifyPlayer(db:Pool,userId:string,payload:Payload){
  if(!publicKey)return;
  try{
    const {rows}=await db.query<Device>("SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE user_id=$1",[userId]);
    await Promise.all(rows.map(r=>sendDevice(db,r,payload,86400)));
  }catch(e){console.error("[push] failed",(e as Error).name);}
}

export const SUPPORT_PUSH = {
  title: "WINBCASINO",
  body: "You have received a new message from WINBCASINO Support. Tap to view your conversation.",
  url: "/support.html?chat=1",
  tag: "support-reply",
};
