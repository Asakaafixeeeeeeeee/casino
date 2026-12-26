import {liveModel} from "./liveModel.js";
import type { Pool, PoolClient } from "pg";
import { postMovement,SystemAccount } from "./balanceService.js";
import { assertGameOpen,assertStakeAllowed } from "../games/availability.js";
import { getLimits } from "./responsibleGaming.js";
import { AdminError } from "./admin.js";
import { transaction } from "./sportsFeed.js";
import { grade,type Event } from "./sportsMarkets.js";
import { notifyPlayer } from "./push.js";

const uuid=/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const ghs=(n:number)=>"GHS "+n.toFixed(2);
function invalid(message:string):never{throw new AdminError("sports",message,409);}
type Pick={id:string;odds:number};
export function returns(stake:number,prices:number[]){
  let numerator=BigInt(Math.round(stake*100)), denominator=1n;
  for(const price of prices){
    numerator*=BigInt(Math.round(price*100000)); denominator*=100000n;
  }
  return Number((numerator+denominator/2n)/denominator)/100;
}
type Kind="bet"|"win"|"cashout"|"void";
async function movement(c:PoolClient,id:string,userId:string,amountMajor:number,kind:Kind){
  const credit=kind!=="bet";
  await postMovement(c,{
    idempotencyKey:kind+":football:"+id,entryType:kind==="void"?"BET_VOID":credit?"BET_SETTLED":"BET_PLACED",
    description:"Football "+(kind==="cashout"?"cash out ":credit?"return ":"stake ")+id,
    legs:[
      {userId,currencyCode:"GHS",direction:credit?"CREDIT":"DEBIT",amountMajor},
      {userId:null,systemAccount:SystemAccount.House,currencyCode:"GHS",direction:credit?"DEBIT":"CREDIT",amountMajor}
    ]
  });
}
export async function placeSports(db:Pool,userId:string,input:{stake:number;key:string;picks:Pick[]}){
  const {stake,key,picks}=input;
  if(!uuid.test(key)||!Number.isFinite(stake)||stake<=0||stake>100000||Math.round(stake*100)/100!==stake||
    !Array.isArray(picks)||!picks.length||picks.length>20||picks.some(p=>!uuid.test(p?.id)))invalid("Check your stake and selections.");
  await assertGameOpen(db,"football");
  await assertStakeAllowed(db,"football",stake,userId);
  if((await getLimits(db,userId)).excludedUntil)invalid("Your break is active.");
  return transaction(db,async c=>{
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",["sports:"+userId]);
    const previous=(await c.query("SELECT id,stake,potential FROM sports_slips WHERE user_id=$1 AND request_id=$2",[userId,key])).rows[0];
    if(previous)return previous;
    if(!(await c.query("SELECT id FROM football_settings WHERE enabled AND wagering_enabled FOR SHARE")).rows.length)invalid("Betting is paused.");
    const ids=picks.map(p=>p.id);
    await c.query(`SELECT f.id FROM football_fixtures f JOIN football_markets m ON f.id=m.fixture_id
      WHERE m.id=ANY($1::uuid[]) ORDER BY f.id,m.id FOR UPDATE OF f,m`,[ids]);
    const lines=(await c.query(`SELECT p.*,f.status,f.source,f.home_score,f.away_score,f.extra,sports_seconds(f) seconds,m.max_stake m_stake,m.max_payout m_payout,f.max_stake f_stake,f.max_payout f_payout
      FROM sports_prices p JOIN football_markets m ON m.id=p.id JOIN football_fixtures f ON f.id=p.fixture_id
      WHERE p.id=ANY($1::uuid[]) AND p.visible AND NOT p.locked`,[ids])).rows;
    for(const l of lines)Object.assign(l,liveModel(l)(l));
    if(lines.some(l=>l.locked)||lines.length!==ids.length||new Set(lines.map(l=>l.fixture_id)).size!==ids.length||
      picks.some(p=>!lines.some(l=>l.id===p.id&&Number(l.odds)===p.odds)))invalid("Market closed or price changed. Reselect your picks.");
    const total=returns(stake,lines.map(l=>Number(l.odds)));
    const caps=(k:string)=>lines.map(l=>l[k]).filter(x=>x!==null).map(Number);
    const maxStake=Math.min(...caps("m_stake"),...caps("f_stake")), maxPayout=Math.min(1000000,...caps("m_payout"),...caps("f_payout"));
    if(stake>maxStake)invalid("Maximum stake for this selection is "+ghs(maxStake)+".");
    if(total>maxPayout)invalid("Maximum return for this bet is "+ghs(maxPayout)+".");
    const slip=(await c.query("INSERT INTO sports_slips(user_id,request_id,stake,potential) VALUES($1,$2,$3,$4) RETURNING id,stake,potential",[userId,key,stake,total])).rows[0];
    for(const line of lines)await c.query("INSERT INTO sports_legs(slip,line,odds) VALUES($1,$2,$3)",[slip.id,line.id,line.odds]);
    await movement(c,slip.id,userId,stake,"bet");
    return slip;
  });
}
/** Current cash-out offer: stake × Π(placed odds / current odds) less 8%, only while every leg is still open. */
async function offer(c:Pool|PoolClient,slipId:string){
  const {rows}=await c.query(`SELECT s.stake,s.potential,b.odds placed,p.odds,p.key,p.name,p.locked,p.visible,
    f.status,f.source,f.home_score,f.away_score,f.extra,sports_seconds(f) seconds
    FROM sports_slips s JOIN sports_legs b ON b.slip=s.id JOIN sports_cashout_prices p ON p.id=b.line
    JOIN football_fixtures f ON f.id=p.fixture_id WHERE s.id=$1 AND s.status='OPEN'`,[slipId]);
  for(const row of rows)Object.assign(row,liveModel(row)(row,true));
  if(!rows.length||rows.some(r=>r.locked||!r.visible))return null;
  const value=rows.reduce((v,r)=>v*Number(r.placed)/Number(r.odds),Number(rows[0].stake))*0.92;
  return Math.floor(Math.min(value,Number(rows[0].potential))*100)/100;
}
export async function sportsTickets(db:Pool,userId:string){
  const {rows}=await db.query(`SELECT s.id,s.status,s.stake,s.potential,s.payout,s.created_at,s.settled_at,s.acknowledged,
    json_agg(json_build_object('line_id',b.line,'game_id',f.id,'match',h.name||' v '||a.name,'key',m.market_key,'name',m.selection,'odds',b.odds,'result',b.result,
    'home_score',f.home_score,'away_score',f.away_score,'status',f.status,'starts_at',f.starts_at,'half',f.half,'extra',f.extra,'extra1',f.extra1,
    'running',f.clock_at IS NOT NULL,'seconds',sports_seconds(f)) ORDER BY f.starts_at) AS legs
    FROM sports_slips s JOIN sports_legs b ON s.id=b.slip JOIN football_markets m ON m.id=b.line
    JOIN football_fixtures f ON f.id=m.fixture_id JOIN football_teams h ON h.id=f.home_team_id JOIN football_teams a ON a.id=f.away_team_id
    WHERE s.user_id=$1 GROUP BY s.id ORDER BY s.created_at DESC LIMIT 300`,[userId]);
  for(const s of rows)if(s.status==="OPEN")s.cashout=await offer(db,s.id);
  const hidden=(s:typeof rows[number])=>s.status==="WIN"&&!s.acknowledged;
  return {open:rows.filter(s=>s.status==="OPEN"),wins:rows.filter(hidden),history:rows.filter(s=>s.status!=="OPEN"&&!hidden(s))};
}
export async function cashOut(db:Pool,userId:string,id:string,expected:number){
  if(!uuid.test(id)||!Number.isFinite(expected))invalid("Cash out unavailable.");
  await assertGameOpen(db,"football");
  return transaction(db,async c=>{
    const s=(await c.query("SELECT id FROM sports_slips WHERE id=$1 AND user_id=$2 AND status='OPEN' FOR UPDATE",[id,userId])).rows[0];
    if(!s)invalid("This bet is already settled.");
    await c.query(`SELECT m.id FROM sports_legs b JOIN football_markets m ON m.id=b.line JOIN football_fixtures f ON f.id=m.fixture_id WHERE b.slip=$1 ORDER BY f.id,m.id FOR UPDATE OF f,m`,[id]);
    const value=await offer(c,id);
    if(value===null||value<0.01)invalid("Cash out is suspended right now.");
    if(value!==expected)invalid("Cash out value changed to "+ghs(value)+". Try again.");
    await c.query("UPDATE sports_slips SET status='CASHED_OUT',payout=$2,settled_at=now(),acknowledged=now() WHERE id=$1",[id,value]);
    await movement(c,id,userId,value,"cashout");
    return {id,payout:value};
  });
}
export async function acknowledge(db:Pool,userId:string,id:string){
  const result=await db.query("UPDATE sports_slips SET acknowledged=coalesce(acknowledged,now()) WHERE user_id=$1 AND id=$2 AND status='WIN' RETURNING id",[userId,id]);
  if(!result.rows.length)invalid("Win not found.");
  return result.rows[0];
}
/** Push a phone notification to every player holding an open bet on this match. Never throws. */
export async function notifyStakers(db:Pool,fixtureId:string,title:string,body:string){
  try{
    const {rows}=await db.query(`SELECT DISTINCT s.user_id FROM sports_slips s JOIN sports_legs b ON b.slip=s.id
      JOIN football_markets m ON m.id=b.line WHERE m.fixture_id=$1 AND s.status='OPEN'`,[fixtureId]);
    await Promise.all(rows.map(r=>notifyPlayer(db,r.user_id,{title,body,url:"/sports.html#open",tag:"match-"+fixtureId})));
  }catch(e){console.error("[sports push]",(e as Error).message);}
}
export async function settleSports(db:Pool){
  const {rows}=await db.query(`SELECT DISTINCT s.id FROM sports_slips s JOIN sports_legs b ON s.id=b.slip
    JOIN football_markets m ON b.line=m.id JOIN football_fixtures f ON f.id=m.fixture_id
    WHERE s.status='OPEN' AND f.status IN ('FINISHED','CANCELLED','POSTPONED')`);
  const won:{user:string;payout:number}[]=[];
  for(const row of rows)await transaction(db,async c=>{
    const s=(await c.query("SELECT * FROM sports_slips WHERE id=$1 AND status='OPEN' FOR UPDATE",[row.id])).rows[0];
    if(!s)return;
    const legs=(await c.query(`SELECT b.line,m.fixture_id,m.market_key,m.selection,m.result,b.odds,f.home_score,f.away_score,
      f.ht_home,f.ht_away,f.status,f.source FROM sports_legs b JOIN football_markets m ON m.id=b.line
      JOIN football_fixtures f ON f.id=m.fixture_id WHERE b.slip=$1`,[s.id])).rows;
    const events=new Map<string,Event[]>();
    for(const id of new Set(legs.map(l=>l.fixture_id as string)))
      events.set(id,(await c.query("SELECT kind,team,player,minute FROM sports_events WHERE fixture_id=$1 ORDER BY id",[id])).rows);
    const results=legs.map(l=>grade(l,events.get(l.fixture_id)));
    for(const [i,l] of legs.entries())if(results[i])await c.query("UPDATE sports_legs SET result=$3 WHERE slip=$1 AND line=$2",[s.id,l.line,results[i]]);
    if(results.includes(null)&&!results.includes("LOSS"))return;
    const payout=results.includes("LOSS")?0:returns(Number(s.stake),legs.map((l,i)=>{
      const r=results[i];
      return r==="VOID"?1:r==="HALF_LOSS"?0.5:r==="HALF_WIN"?(1+Number(l.odds))/2:Number(l.odds);
    }));
    const status=results.every(r=>r==="VOID")?"VOID":payout>Number(s.stake)?"WIN":"LOST";
    await c.query("UPDATE sports_slips SET status=$2,payout=$3,settled_at=now() WHERE id=$1",[s.id,status,payout]);
    if(payout>0)await movement(c,s.id,s.user_id,payout,status==="VOID"?"void":"win");
    if(status==="WIN")won.push({user:s.user_id,payout});
  });
  for(const w of won)await notifyPlayer(db,w.user,{title:"You won "+ghs(w.payout)+"!",body:"Your football bet won. Tap to collect your trophy.",url:"/sports.html#open",tag:"football-win"});
}
