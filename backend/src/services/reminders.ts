import type {Pool} from "pg";
import {assertGameOpen} from "../games/availability.js";
import {pushPublicKey,sendDevice} from "./push.js";

const games=[
  ["volta-mines","/mines.html","Mines","Reveal stars while avoiding the mines."],
  ["roulette","/roulette.html","Roulette","Explore the wheel and see how number and colour bets work."],
  ["magic-ball","/magicball.html","Magic Ball","Which cup hides the ball? Check the rules before choosing."],
  ["volta-goal","/goal.html","Goal","Explore the penalty shootout and its rules."],
  ["volta-crossing","/crossing.html","Crossing","See how the lanes work and when you can stop."]
] as const;

export async function casinoAdvert(db:Pool,now:Date){
  const hour=now.getUTCHours();
  if(hour<9||hour>=21)return null;
  const offset=Math.floor(now.getTime()/86400000);
  for(let i=0;i<games.length;i++){
    const [id,url,name,description]=games[(offset+i)%games.length]!;
    try{await assertGameOpen(db,id);}catch{continue;}
    const remaining=(21-hour)*3600-now.getUTCMinutes()*60-now.getUTCSeconds();
    return {body:name+" on WINBCASINO. "+description,url,ttl:Math.min(remaining,1800)};
  }
  return null;
}

export async function reminder(db:Pool,now:Date){
  const hour=now.getUTCHours();
  if(hour<9||hour>=21)return null;
  const quiet=Math.floor((Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate(),21)-now.getTime())/1000);
  const match=(await db.query(`SELECT h.name AS home,a.name AS away,f.starts_at FROM football_fixtures f
    JOIN football_teams h ON h.id=f.home_team_id JOIN football_teams a ON a.id=f.away_team_id
    JOIN football_settings s ON s.id=1 AND s.enabled AND s.wagering_enabled
    WHERE f.source='provider' AND f.status='SCHEDULED' AND f.published
    AND f.starts_at BETWEEN $1::timestamptz+interval '5 minutes' AND $1::timestamptz+interval '45 minutes'
    AND EXISTS(SELECT 1 FROM sports_prices p WHERE p.fixture_id=f.id AND p.visible AND NOT p.locked)
    ORDER BY f.starts_at,f.id LIMIT 1`,[now])).rows[0];
  if(match){
    await assertGameOpen(db,"football");
    const start=new Date(match.starts_at);
    return {body:match.home+" vs "+match.away+" kicks off at "+start.toISOString().slice(11,16)+" GMT. View the available markets before kickoff.",
      url:"/sports.html",ttl:Math.min(quiet,Math.floor((start.getTime()-now.getTime())/1000))};
  }
  // Reserve the afternoon for fixtures before offering a game suggestion.
  if(hour<18)return null;
  return casinoAdvert(db,now);
}

export async function runReminders(db:Pool,now=new Date(),launch=false){
  const started=Date.now();
  if(!pushPublicKey()||now.getUTCHours()<9||now.getUTCHours()>=21)return;
  if(!launch&&!(await db.query("SELECT 1 FROM push_subscriptions WHERE promotions LIMIT 1")).rowCount)return;
  const msg=launch?await casinoAdvert(db,now):await reminder(db,now);
  if(!msg||msg.ttl<=0)return;
  if(launch){
    await db.query("CREATE TABLE IF NOT EXISTS casino_preview_receipt (id integer PRIMARY KEY, claimed int DEFAULT 0, accepted int DEFAULT 0, done boolean DEFAULT false)");
    if(!(await db.query("INSERT INTO casino_preview_receipt(id) VALUES(1) ON CONFLICT DO NOTHING")).rowCount)return;
  }
  const {rows}=await db.query(`WITH candidates AS (
    SELECT u.id FROM users u WHERE u.status='ACTIVE' AND u.restriction IS NULL
    AND (u.last_promo_at IS NULL OR u.last_promo_at<=$1::timestamptz-interval '24 hours')
    AND NOT EXISTS(SELECT 1 FROM player_limits l WHERE l.user_id=u.id AND l.excluded_until>$1)
    AND EXISTS(SELECT 1 FROM push_subscriptions p WHERE p.user_id=u.id AND p.promotions)
    ORDER BY u.last_promo_at NULLS FIRST,u.id LIMIT $2 FOR UPDATE SKIP LOCKED
    ) UPDATE users u SET last_promo_at=$1 FROM candidates c WHERE u.id=c.id RETURNING u.id`,[now,launch?null:100]);
  if(launch)await db.query("UPDATE casino_preview_receipt SET claimed=$1 WHERE id=1",[rows.length]);
  for(const row of rows){
    const ttl=msg.ttl-Math.ceil((Date.now()-started)/1000);
    if(ttl<=0)break;
    const sub=(await db.query(`SELECT p.* FROM push_subscriptions p JOIN users u ON u.id=p.user_id
      WHERE p.user_id=$1 AND p.promotions AND u.status='ACTIVE' AND u.restriction IS NULL
      AND NOT EXISTS(SELECT 1 FROM player_limits l WHERE l.user_id=p.user_id AND l.excluded_until>now())
      ORDER BY p.last_ok_at DESC NULLS LAST,p.id DESC LIMIT 1`,[row.id])).rows[0];
    if(sub){
      const accepted=await sendDevice(db,sub,{title:"WINBCASINO",body:msg.body+" 18+ • Play responsibly.",url:msg.url,tag:"daily-reminder"},ttl);
      if(launch&&accepted)await db.query("UPDATE casino_preview_receipt SET accepted=accepted+1 WHERE id=1");
    }
  }
  if(launch)await db.query("UPDATE casino_preview_receipt SET done=true WHERE id=1");
}

let lastCheck=0;
export function remindersRunning(){return Date.now()-lastCheck<180000;}
export function startReminders(db:Pool){
  let busy=false;
  async function tick(){
    if(busy)return;
    busy=true;
    try{await runReminders(db);lastCheck=Date.now();}catch(e){console.error("Reminder check failed",(e as Error).name);}
    finally{busy=false;}
  }
  async function launch(){
    busy=true;
    try{
      const now=new Date();
      if(now.toISOString().startsWith("2026-12-22")&&now.getUTCHours()===18)
        await runReminders(db,now,true);
    }catch(e){console.error("Casino preview failed",(e as Error).name);}
    finally{busy=false;void tick();}
  }
  void launch();
  setInterval(tick,60000).unref();
}
