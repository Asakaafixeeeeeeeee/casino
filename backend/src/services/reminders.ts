import type {Pool} from "pg";
import {assertGameOpen} from "../games/availability.js";
import {pushPublicKey,sendDevice} from "./push.js";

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
  const choices=["Goal","Mines"];
  if(Math.floor(now.getTime()/86400000)%2)choices.reverse();
  for(const game of choices){
    const id=game.toLowerCase();
    try{await assertGameOpen(db,"volta-"+id);}catch{continue;}
    return {body:"Explore "+game+" on WINBCASINO. See how it works and check the rules before playing.",url:"/"+id+".html",ttl:Math.min(quiet,1800)};
  }
  return null;
}

export async function runReminders(db:Pool,now=new Date()){
  const started=Date.now();
  if(!pushPublicKey()||now.getUTCHours()<9||now.getUTCHours()>=21)return;
  if(!(await db.query("SELECT 1 FROM push_subscriptions WHERE promotions LIMIT 1")).rowCount)return;
  const msg=await reminder(db,now);
  if(!msg||msg.ttl<=0)return;
  const {rows}=await db.query(`WITH candidates AS (
    SELECT u.id FROM users u WHERE u.status='ACTIVE' AND u.restriction IS NULL
    AND (u.last_promo_at IS NULL OR u.last_promo_at<=$1::timestamptz-interval '24 hours')
    AND NOT EXISTS(SELECT 1 FROM player_limits l WHERE l.user_id=u.id AND l.excluded_until>$1)
    AND EXISTS(SELECT 1 FROM push_subscriptions p WHERE p.user_id=u.id AND p.promotions)
    ORDER BY u.last_promo_at NULLS FIRST,u.id LIMIT 100 FOR UPDATE SKIP LOCKED
    ) UPDATE users u SET last_promo_at=$1 FROM candidates c WHERE u.id=c.id RETURNING u.id`,[now]);
  for(const row of rows){
    const ttl=msg.ttl-Math.ceil((Date.now()-started)/1000);
    if(ttl<=0)break;
    const sub=(await db.query(`SELECT p.* FROM push_subscriptions p JOIN users u ON u.id=p.user_id
      WHERE p.user_id=$1 AND p.promotions AND u.status='ACTIVE' AND u.restriction IS NULL
      AND NOT EXISTS(SELECT 1 FROM player_limits l WHERE l.user_id=p.user_id AND l.excluded_until>now())
      ORDER BY p.last_ok_at DESC NULLS LAST,p.id DESC LIMIT 1`,[row.id])).rows[0];
    if(sub)await sendDevice(db,sub,{title:"WINBCASINO",body:msg.body+" 18+ • Play responsibly.",url:msg.url,tag:"daily-reminder"},ttl);
  }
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
  void tick();
  setInterval(tick,60000).unref();
}
