import type { Pool, PoolClient } from "pg";
import { postMovement,SystemAccount } from "./balanceService.js";
import { assertGameOpen,assertStakeAllowed } from "../games/availability.js";
import { getLimits } from "./responsibleGaming.js";
import { AdminError } from "./admin.js";
import { transaction } from "./sportsFeed.js";

const uuid=/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
function invalid(message:string):never{throw new AdminError("sports",message,409);}
type Pick={id:string;odds:number};
function returns(stake:number,prices:number[]){
  let numerator=BigInt(Math.round(stake*100)), denominator=1n;
  for(const price of prices){
    numerator*=BigInt(Math.round(price*100000)); denominator*=100000n;
  }
  return Number((numerator+denominator/2n)/denominator)/100;
}
async function movement(c:PoolClient,id:string,userId:string,amountMajor:number,win:boolean){
  await postMovement(c,{
    idempotencyKey:(win?"win":"bet")+":football:"+id,entryType:win?"BET_SETTLED":"BET_PLACED",
    description:"Football "+(win?"return ":"stake ")+id,
    legs:[
      {userId,currencyCode:"GHS",direction:win?"CREDIT":"DEBIT",amountMajor},
      {userId:null,systemAccount:SystemAccount.House,currencyCode:"GHS",direction:win?"DEBIT":"CREDIT",amountMajor}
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
    const previous=(await c.query("SELECT id FROM sports_slips WHERE user_id=$1 AND request_id=$2",[userId,key])).rows[0];
    if(previous)return previous;
    if(!(await c.query("SELECT id FROM football_settings WHERE enabled AND wagering_enabled FOR SHARE")).rows.length)invalid("Betting is paused.");
    const ids=picks.map(p=>p.id);
    await c.query(`SELECT f.id FROM football_fixtures f JOIN football_markets m ON f.id=m.fixture_id
      WHERE m.id=ANY($1::uuid[]) ORDER BY f.id,m.id FOR UPDATE OF f,m`,[ids]);
    const lines=(await c.query("SELECT * FROM sports_prices WHERE id=ANY($1::uuid[]) AND visible AND NOT locked",[ids])).rows;
    if(lines.length!==ids.length||new Set(lines.map(l=>l.fixture_id)).size!==ids.length||
      picks.some(p=>!lines.some(l=>l.id===p.id&&Number(l.odds)===p.odds)))invalid("Market closed or price changed. Reselect your picks.");
    const total=returns(stake,lines.map(l=>Number(l.odds)));
    if(total>1000000)invalid("Maximum return is GHS 1,000,000.");
    const slip=(await c.query("INSERT INTO sports_slips(user_id,request_id,stake,potential) VALUES($1,$2,$3,$4) RETURNING id",[userId,key,stake,total])).rows[0];
    for(const line of lines)await c.query("INSERT INTO sports_legs VALUES($1,$2,$3)",[slip.id,line.id,line.odds]);
    await movement(c,slip.id,userId,stake,false);
    return slip;
  });
}
export async function sportsTickets(db:Pool,userId:string){
  const {rows}=await db.query(`SELECT s.id,s.status,s.stake,s.potential,s.payout,s.created_at,s.acknowledged,
    json_agg(json_build_object('match',h.name||' v '||a.name,'key',m.market_key,'name',m.selection,'odds',b.odds,
    'game_id',f.id,'result',m.result,'home_score',f.home_score,'away_score',f.away_score,'status',f.status,'starts_at',f.starts_at,
    'seconds',CASE WHEN f.automatic THEN greatest(0,least((90+f.extra)*60,floor(extract(epoch from now()-f.starts_at))::int)) ELSE f.elapsed END)) AS legs
    FROM sports_slips s JOIN sports_legs b ON s.id=b.slip JOIN football_markets m ON m.id=b.line
    JOIN football_fixtures f ON f.id=m.fixture_id JOIN football_teams h ON h.id=f.home_team_id JOIN football_teams a ON a.id=f.away_team_id
    WHERE s.user_id=$1 GROUP BY s.id ORDER BY s.created_at DESC`,[userId]);
  for(const ticket of rows) for(const leg of ticket.legs){
    leg.result=grade({...leg,market_key:leg.key,selection:leg.name});
  }
  const hidden=(s:typeof rows[number])=>s.status==="WIN"&&!s.acknowledged;
  return {open:rows.filter(s=>s.status==="OPEN"),wins:rows.filter(hidden),history:rows.filter(s=>s.status!=="OPEN"&&!hidden(s))};
}
export async function acknowledge(db:Pool,userId:string,id:string){
  const result=await db.query("UPDATE sports_slips SET acknowledged=coalesce(acknowledged,now()) WHERE user_id=$1 AND id=$2 AND status='WIN' RETURNING id",[userId,id]);
  if(!result.rows.length)invalid("Win not found.");
  return result.rows[0];
}
function grade(m:Record<string,any>){
  if(m.status==="CANCELLED")return "VOID";
  if(m.status!=="FINISHED")return null;
  if(m.result)return m.result;
  const h=m.home_score,a=m.away_score;
  if(h===null||a===null)return null;
  const winner=h>a?"1":h===a?"X":"2";
  const pick=m.selection.toUpperCase().replace("HOME","1").replace("AWAY","2").replace("DRAW","X");
  const result=(won:boolean)=>won?"WIN":"LOSS";
  if(m.market_key==="1X2"&&["1","X","2"].includes(pick))return result(pick===winner);
  if(m.market_key==="Double Chance"&&["1X","X2","12"].includes(pick))return result(pick.includes(winner));
  if(m.market_key==="Draw No Bet"&&["1","2"].includes(pick))return h===a?"VOID":result(pick===winner);
  if(m.market_key==="BTTS"&&["YES","NO"].includes(pick))return result((h>0&&a>0)===(pick==="YES"));
  if(m.market_key==="Correct Score"&&/^\d+[-:]\d+$/.test(pick))return result(pick.replace(":","-")===h+"-"+a);
  const total=/^Over\/Under (\d+(?:\.5)?)$/.exec(m.market_key);
  if(total&&["OVER","UNDER"].includes(pick))return h+a===Number(total[1])?"VOID":result((h+a>Number(total[1]))===(pick==="OVER"));
  return null;
}
export async function settleSports(db:Pool){
  const {rows}=await db.query(`SELECT DISTINCT s.id FROM sports_slips s JOIN sports_legs b ON s.id=b.slip
    JOIN football_markets m ON b.line=m.id JOIN football_fixtures f ON f.id=m.fixture_id
    WHERE s.status='OPEN' AND f.status IN ('FINISHED','CANCELLED')`);
  for(const row of rows)await transaction(db,async c=>{
    const s=(await c.query("SELECT * FROM sports_slips WHERE id=$1 AND status='OPEN' FOR UPDATE",[row.id])).rows[0];
    if(!s)return;
    const legs=(await c.query(`SELECT m.market_key,m.selection,m.result,b.odds,f.home_score,f.away_score,f.status
      FROM sports_legs b JOIN football_markets m ON m.id=b.line JOIN football_fixtures f ON f.id=m.fixture_id WHERE b.slip=$1`,[s.id])).rows;
    const results=legs.map(grade);
    if(results.includes(null)&&!results.includes("LOSS"))return;
    const payout=results.includes("LOSS")?0:returns(Number(s.stake),legs.map((l,i)=>{
      const r=results[i];
      return r==="VOID"?1:r==="HALF_LOSS"?0.5:r==="HALF_WIN"?(1+Number(l.odds))/2:Number(l.odds);
    }));
    const status=results.every(r=>r==="VOID")?"VOID":payout>Number(s.stake)?"WIN":"LOST";
    await c.query("UPDATE sports_slips SET status=$2,payout=$3,settled_at=now() WHERE id=$1",[s.id,status,payout]);
    if(payout>0)await movement(c,s.id,s.user_id,payout,true);
  });
}
