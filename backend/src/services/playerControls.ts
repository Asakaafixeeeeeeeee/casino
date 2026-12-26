import type {Pool,PoolClient} from "pg";
import {AdminError,logAction} from "./admin.js";

type DB=Pool|PoolClient;
const actions=["stake","deposit","withdraw"];
const destinations=["","me","deposit","casino","history","sports","support"];
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function check(ok:unknown,message:string):asserts ok{
  if(!ok)throw new AdminError("invalid_control",message);
}

export async function locks(db:DB,id:string){
  check(uuid.test(id),"Invalid player.");
  const result=await db.query("SELECT action,reason FROM player_action_locks WHERE user_id=$1",[id]);
  return Object.fromEntries(result.rows.map(r=>[r.action,r.reason]));
}

export async function blockedReason(db:DB,id:string,action:string){
  return (await db.query("SELECT reason FROM player_action_locks WHERE user_id=$1 AND action=$2",[id,action])).rows[0]?.reason as string|undefined;
}

async function transaction<T>(db:Pool,fn:(c:PoolClient)=>Promise<T>){
  const c=await db.connect();
  try{
    await c.query("BEGIN");
    const result=await fn(c);
    await c.query("COMMIT");
    return result;
  }catch(e){await c.query("ROLLBACK");throw e;}
  finally{c.release();}
}

export async function setActionLock(db:Pool,admin:string,id:string,input:Record<string,unknown>){
  const {action,locked}=input;
  const reason=typeof input.reason==="string"?input.reason.trim():"";
  check(uuid.test(id)&&typeof action==="string"&&actions.includes(action)&&typeof locked==="boolean","Choose a player and action.");
  check(!locked||(reason.length>0&&reason.length<=240),"Enter a reason of up to 240 characters.");
  return transaction(db,async c=>{
    check((await c.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[id])).rowCount,"Player not found.");
    if(locked)await c.query(`INSERT INTO player_action_locks(user_id,action,reason) VALUES($1,$2,$3)
      ON CONFLICT(user_id,action) DO UPDATE SET reason=excluded.reason`,[id,action,reason]);
    else await c.query("DELETE FROM player_action_locks WHERE user_id=$1 AND action=$2",[id,action]);
    await logAction(c,admin,locked?"player.lock":"player.unlock",id,{action,reason:locked?reason:""});
    return {locks:await locks(c,id)};
  });
}

export async function sendNotice(db:Pool,admin:string,input:Record<string,unknown>){
  const {target,destination,id}=input;
  const message=typeof input.message==="string"?input.message.trim():"";
  check(typeof target==="string"&&(target==="all"||uuid.test(target)),"Select the audience.");
  check(typeof id==="string"&&uuid.test(id)&&typeof destination==="string"&&destinations.includes(destination),"Invalid message or destination.");
  check(message.length&&message.length<=400,"Enter a message of up to 400 characters.");
  return transaction(db,async c=>{
    const inserted=await c.query("INSERT INTO player_notices(id,message,destination) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[id,message,destination]);
    if(!inserted.rowCount)return {sent:false,duplicate:true};
    const recipients=await c.query(`INSERT INTO player_notice_inbox(user_id,notice_id)
      SELECT id,$1 FROM users WHERE status<>'CLOSED' AND ($2::uuid IS NULL OR id=$2)`,[id,target==="all"?null:target]);
    check(recipients.rowCount,"No eligible players found.");
    await logAction(c,admin,"player.notice",target==="all"?null:target,{id,destination,message,count:recipients.rowCount});
    return {sent:true,count:recipients.rowCount};
  });
}

// Older settlement notices share the decision timestamp and include the ticket ID.
const skipScoreNotice=`NOT (n.destination='history' AND n.message LIKE 'Score corrected for %' AND EXISTS (
  SELECT 1 FROM score_corrections r JOIN score_correction_tickets t ON t.correction=r.id
  WHERE r.decided_at=n.created_at AND strpos(n.message,'. Ticket '||t.slip::text||' is ')>0))`;

export async function playerControls(db:Pool,id:string){
  const notice=(await db.query(`SELECT n.id FROM player_notice_inbox i JOIN player_notices n ON n.id=i.notice_id
    WHERE i.user_id=$1 AND i.shown_at IS NULL AND ${skipScoreNotice} ORDER BY n.created_at,n.id LIMIT 1`,[id])).rows[0];
  return {locks:await locks(db,id),pending:notice?.id||null};
}

export async function claimNotice(db:Pool,user:string,id:string){
  if(!uuid.test(id))return {notice:null};
  const result=await db.query(`UPDATE player_notice_inbox i SET shown_at=now() FROM player_notices n
    WHERE i.user_id=$1 AND i.notice_id=$2 AND i.shown_at IS NULL AND n.id=i.notice_id AND ${skipScoreNotice}
    RETURNING n.id,n.message,n.destination`,[user,id]);
  return {notice:result.rows[0]||null};
}
