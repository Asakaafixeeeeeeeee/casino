import {supported} from "../services/liveModel.js";
import {Router} from "express";
import {randomBytes,createHash,scrypt,timingSafeEqual} from "node:crypto";
import {promisify} from "node:util";
import type {Pool,PoolClient} from "pg";
import {transaction,label} from "../services/sportsFeed.js";
import {AdminError} from "../services/admin.js";
import {generateMarkets} from "../services/sportsMarkets.js";
import {parseTeamLogo} from "../services/football.js";

type Input=Record<string,any>;
const derive=promisify(scrypt);
const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
const secret=()=>randomBytes(32).toString("hex");
function check(ok:unknown,message:string,status=400):asserts ok{
  if(!ok)throw new AdminError("partner_error",message,status);
}
function uuid(value:unknown){
  check(typeof value==="string"&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value),"Invalid reference.");
  return value;
}
export async function partnerLogin(db:Pool,b:Input){
  const phone=String(b.phone||"").replace(/[ ()-]/g,"").replace(/^\+?233/,"0");
  check(/^0[25]\d{8}$/.test(phone)&&typeof b.pin==="string"&&/^\d{4}$/.test(b.pin),"Enter a Ghana mobile number and four-digit PIN.");
  const create=b.mode==="create";
  if(create)check((await db.query("SELECT 1 FROM fixture_invite WHERE token=$1",[uuid(b.invite)])).rowCount,"Ask the admin for the current signup link.",403);
  else check(b.mode==="login","Choose login or registration.");
  const attempt=await db.query(`INSERT INTO fixture_attempts VALUES($1,1,now()+interval '15 minutes')
    ON CONFLICT(phone) DO UPDATE SET attempts=CASE WHEN fixture_attempts.until_at<=now() THEN 1 ELSE fixture_attempts.attempts+1 END,
    until_at=CASE WHEN fixture_attempts.until_at<=now() THEN now()+interval '15 minutes' ELSE fixture_attempts.until_at END RETURNING attempts`,[phone]);
  check(attempt.rows[0].attempts<=5,"Too many attempts. Try again in 15 minutes.",429);
  const account=(await db.query("SELECT pin_hash FROM fixture_partners WHERE phone=$1",[phone])).rows[0];
  const [salt,expected]=account?.pin_hash.split(":")||[secret(),""];
  const hash=await derive(b.pin,salt,32) as Buffer;
  if(create){
    check(!account,"This number already has a partner account. Sign in instead.",409);
    const inserted=await db.query("INSERT INTO fixture_partners(phone,pin_hash) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id",[phone,salt+":"+hash.toString("hex")]);
    check(inserted.rowCount,"Already registered. Sign in.",409);
  }else check(account&&timingSafeEqual(hash,Buffer.from(expected,"hex")),"Check the number and PIN.",401);
  const token=secret();
  const updated=await db.query("UPDATE fixture_partners SET session_hash=$1, expires_at=now()+interval '7 days' WHERE phone=$2 AND status<>'blocked' RETURNING id,status",[digest(token),phone]);
  check(updated.rowCount,"Partner access is disabled.",403);
  await db.query("DELETE FROM fixture_attempts WHERE phone=$1",[phone]);
  return {token,status:updated.rows[0].status};
}
async function extendLive(c:PoolClient,id:string,review:any[]){
  const lines=(review.length?review:generateMarkets(()=>0.5)).filter(l=>l.key!=="1X2").map(l=>({...l,suspended:!supported.test(l.key)}));
  await c.query(`INSERT INTO football_markets(fixture_id,market_key,selection,odds,source,suspended)
    SELECT $1,x.key,x.name,x.odds,'custom',x.suspended FROM jsonb_to_recordset($2::jsonb) AS x(key text,name text,odds numeric,suspended boolean)
    ON CONFLICT(fixture_id,market_key,selection) DO NOTHING`,[id,JSON.stringify(lines)]);
}
const selectMatches=`SELECT (s.approved_by IS NOT NULL AND EXISTS(SELECT 1 FROM football_admin_activity WHERE entity_id=f.id::text AND action='partner.livePrices')
  AND NOT EXISTS(SELECT 1 FROM football_markets WHERE fixture_id=f.id AND market_key<>'1X2')) partial_live,
  EXISTS(SELECT 1 FROM football_admin_activity WHERE action='partner.rejectLive' AND entity_id=f.id::text) rejected,f.id,f.published,f.status,f.starts_at,h.name home,a.name away,l.name league,f.home_score,f.away_score,
  (SELECT details FROM football_admin_activity WHERE entity_id=f.id::text AND action='partner.report' ORDER BY id DESC LIMIT 1) report,
  f.max_stake,f.max_payout,s.review,s.partner_id,(s.approved_by IS NOT NULL OR EXISTS(SELECT 1 FROM football_markets m WHERE m.fixture_id=f.id)) approved
  FROM partner_schedule s JOIN football_fixtures f ON s.fixture_id=f.id JOIN football_teams h ON h.id=f.home_team_id
  JOIN football_teams a ON a.id=f.away_team_id JOIN football_leagues l ON l.id=f.league_id`;
export async function partnerAdmin(db:Pool,admin:string,b?:Input){
  if(!b)return {preview:generateMarkets(),invite:(await db.query("SELECT token FROM fixture_invite")).rows[0].token,
    partners:(await db.query("SELECT id,phone,status FROM fixture_partners ORDER BY created_at DESC")).rows,
    matches:(await db.query(selectMatches+" WHERE (f.status='SCHEDULED' AND f.starts_at>now()) OR f.status IN ('LIVE','HALF_TIME') ORDER BY (f.status='SCHEDULED'),f.starts_at")).rows};
  return transaction(db,async c=>{
    if(b.action==="rotate")await c.query("UPDATE fixture_invite SET token=gen_random_uuid()");
    else if(b.action==="extendLive"){
      const row=(await c.query(`SELECT s.review FROM partner_schedule s JOIN football_fixtures f ON f.id=s.fixture_id JOIN fixture_partners p ON p.id=s.partner_id
        WHERE f.id=$1 AND p.status='active' AND f.status='LIVE' AND f.source='custom' AND f.published AND s.approved_by IS NOT NULL
        AND f.home_score=$2 AND f.away_score=$3 AND f.starts_at=$4 AND sports_seconds(f)<5280
        AND EXISTS(SELECT 1 FROM football_admin_activity WHERE entity_id=f.id::text AND action='partner.livePrices')
        AND NOT EXISTS(SELECT 1 FROM football_markets WHERE fixture_id=f.id AND market_key<>'1X2')
        FOR UPDATE OF f,s,p`,[uuid(b.id),b.hs,b.as,b.start])).rows[0];
      check(row,"Match or prices changed, or live betting closed. Refresh first.",409);
      await extendLive(c,b.id,row.review);
    }
    else if(b.action==="rejectLive"||b.action==="livePrices"){
      const fixture=uuid(b.id);
      const pending=await c.query(`SELECT f.id FROM football_fixtures f JOIN partner_schedule s ON s.fixture_id=f.id
        WHERE f.id=$1 AND f.status='LIVE' AND f.published AND f.source='custom' AND s.approved_by IS NULL FOR UPDATE OF f,s`,[fixture]);
      check(pending.rowCount&&!(await c.query(`SELECT 1 FROM football_admin_activity WHERE action='partner.rejectLive' AND entity_id=$1
        UNION ALL SELECT 1 FROM football_markets WHERE fixture_id=$1::uuid`,[fixture])).rowCount,"This live review has closed.",409);
      if(b.action==="rejectLive"){
        await audit(c,admin,b.action,fixture);
        return {ok:true};
      }
      const row=await c.query(`SELECT f.id,s.review FROM partner_schedule s JOIN football_fixtures f ON f.id=s.fixture_id JOIN fixture_partners p ON p.id=s.partner_id
        WHERE f.id=$1 AND p.status='active' AND s.approved_by IS NULL AND f.status='LIVE' AND f.published AND f.source='custom'
        AND f.home_score=$2 AND f.away_score=$3 AND f.starts_at=$4 AND NOT EXISTS(SELECT 1 FROM football_markets WHERE fixture_id=f.id)
        FOR UPDATE OF f,s,p`,[uuid(b.id),b.hs,b.as,b.start]);
      check(row.rowCount,"Score or markets changed. Refresh first.",409);
      check(Array.isArray(b.prices)&&b.prices.length===3&&b.prices.every((x:number)=>Number.isFinite(x)&&x>1&&x<100000&&+x.toFixed(4)===x),"Enter valid live prices.");
      for(const [i,name] of ["1","X","2"].entries())await c.query("INSERT INTO football_markets(fixture_id,market_key,selection,odds,source,suspended) VALUES($1,'1X2',$2,$3,'custom',false)",[b.id,name,b.prices[i]]);
      if(b.full===true)await extendLive(c,b.id,row.rows[0].review);
      await c.query("UPDATE partner_schedule SET approved_by=$1 WHERE fixture_id=$2",[admin,b.id]);
    }else if(b.action==="approveMarkets"){
      const row=(await c.query(`SELECT s.review FROM partner_schedule s JOIN football_fixtures f ON f.id=s.fixture_id JOIN fixture_partners p ON p.id=s.partner_id
       WHERE f.id=$1 AND p.status='active' AND s.approved_by IS NULL AND f.status='SCHEDULED' AND f.starts_at>now() AND f.source='custom'
       AND f.starts_at=$2 AND NOT EXISTS(SELECT 1 FROM football_markets WHERE fixture_id=f.id) FOR UPDATE OF f,s,p`,[uuid(b.id),b.start])).rows[0];
      check(row?.review?.length,"Match changed or unavailable. Refresh before approving.",409);
      await c.query("UPDATE football_fixtures SET published=true,automatic=true,updated_at=now() WHERE id=$1",[b.id]);
      for(const line of row.review)await c.query("INSERT INTO football_markets(fixture_id,market_key,selection,odds,source,suspended) VALUES($1,$2,$3,$4,'custom',false)",[b.id,line.key,line.name,line.odds]);
      await c.query("UPDATE partner_schedule SET approved_by=$1 WHERE fixture_id=$2",[admin,b.id]);
    }else{
      check(b.action==="active"||b.action==="blocked","Unknown action.");
      check((await c.query(`UPDATE fixture_partners SET status=$1,session_hash=CASE WHEN $1='blocked' THEN NULL ELSE session_hash END WHERE id=$2 RETURNING id`,[b.action,uuid(b.id)])).rowCount,"No partner found.");
    }
    await audit(c,admin,b.action,b.action==="rotate"?null:b.id);
    return {ok:true};
  });
}
async function audit(c:PoolClient,actor:string,action:string,id:string|null){
  await c.query("INSERT INTO football_admin_activity(admin,action,entity_type,entity_id,details) VALUES($1,$2,'match_partner',$3,'{}')",[actor,"partner."+action,id]);
}
function number(v:unknown,max:number,min=0){
  const x=Number(v);
  check(Number.isInteger(x)&&x>=min&&x<=max,"Check match timings and limits.");
  return x;
}
function limit(v:unknown){return v?number(Math.round(Number(v)*100),100000000,100)/100:null;}
async function team(c:PoolClient,league:boolean,name:string,country:string,image:string){
  let src=null;
  if(image){
    if(image.startsWith("https://")){
      check(image.length<2048&&URL.canParse(image),"Invalid logo URL.");
      src=image;
    }else src=parseTeamLogo(image).dataUrl;
  }
  // Reusing an existing club never replaces its shared branding.
  const table=league?"football_leagues":"football_teams";
  const col=league?"logo":src?.startsWith("data:")?"logo_data_url":"logo_url";
  const row=await c.query(`INSERT INTO ${table}(name,country,source,${col}) VALUES($1,$2,'custom',$3)
    ON CONFLICT(source,country,name) DO NOTHING RETURNING id`,[name,country,src]);
  return row.rows[0]?.id||(await c.query(`SELECT id FROM ${table} WHERE name=$1 AND country=$2 AND source='custom'`,[name,country])).rows[0].id;
}
export async function managePartner(db:Pool,token:string,b?:Input){
  const hash=digest(token);
  const where=" FROM fixture_partners WHERE session_hash=$1 AND expires_at>now() AND status<>'blocked'";
  const user=(await db.query("SELECT id,status,phone"+where,[hash])).rows[0];
  check(user,"Sign in to continue.",401);
  if(!b){
    const matches=(await db.query(selectMatches+" WHERE s.partner_id=$1 ORDER BY (f.status IN ('LIVE','HALF_TIME')) DESC,f.starts_at DESC",[user.id])).rows;
    return {...user,matches:matches.map(({review,...rest})=>rest),preview:user.status==="active"?generateMarkets():[]};
  }
  if(b.action==="logout"){await db.query("UPDATE fixture_partners SET session_hash=NULL WHERE session_hash=$1",[hash]);return {ok:true};}
  return transaction(db,async c=>{
    check((await c.query("SELECT id"+where+" AND status='active' FOR UPDATE",[hash])).rowCount,"Awaiting admin approval.",403);
    if(b.action==="limits"){
      const id=uuid(b.id);
      const match=(await c.query(selectMatches+" WHERE s.partner_id=$1 AND f.id=$2 AND f.source='custom' AND f.status IN ('SCHEDULED','LIVE','HALF_TIME') FOR UPDATE OF f,s",[user.id,id])).rows[0];
      check(match,"Choose your own upcoming or live fixture.",403);
      const stake=limit(b.max_stake),payout=limit(b.max_payout);
      if(match.approved){
        check((match.max_stake==null||stake!=null&&stake<=Number(match.max_stake))&&
          (match.max_payout==null||payout!=null&&payout<=Number(match.max_payout)),"Only an admin can raise or remove approved limits.",403);
      }
      await c.query("UPDATE football_fixtures SET max_stake=$2,max_payout=$3,updated_at=now() WHERE id=$1",[id,stake,payout]);
      await audit(c,"partner:"+user.id,"limits",id);
      return {id};
    }
    if(b.action==="score"){
      const id=uuid(b.id);
      const match=(await c.query(selectMatches+" WHERE f.id=$1 AND s.partner_id=$2 AND f.published AND f.source='custom' AND f.status IN ('LIVE','HALF_TIME') FOR UPDATE OF f,s",[id,user.id])).rows[0];
      check(match,"Select your own live match.",403);
      check([b.hs,b.as].every(v=>/^\d{1,2}$/.test(String(v))),"Enter scores from 0 to 99.");
      const hs=Number(b.hs),away=Number(b.as);
      check(b.homeBefore===String(match.home_score??0)&&b.awayBefore===String(match.away_score??0),"Score changed. Refresh before submitting.",409);
      const report=match.approved||!!(await c.query("SELECT 1 FROM football_markets WHERE fixture_id=$1 LIMIT 1",[id])).rowCount;
      if(!report)await c.query("UPDATE football_fixtures SET home_score=$2,away_score=$3,updated_at=now() WHERE id=$1",[id,hs,away]);
      await c.query("INSERT INTO football_admin_activity(admin,action,entity_type,entity_id,details) VALUES($1,$2,'match_partner',$3,$4)",["partner:"+user.id,report?"partner.report":"partner.score",id,JSON.stringify({hs,away,at:new Date()})]);
      return {id,report};
    }
    const start=new Date(b.start);
    check(Number.isFinite(start.getTime())&&start.getTime()>Date.now(),"Select a future kickoff.");
    let id;
    if(b.action==="reschedule"){
      id=uuid(b.id);
      const result=await c.query(`UPDATE football_fixtures f SET starts_at=$1,updated_at=now() WHERE f.id=$2 AND f.status='SCHEDULED'
        AND (f.starts_at>now() OR NOT f.published) AND EXISTS(SELECT 1 FROM partner_schedule WHERE fixture_id=f.id AND partner_id=$3 AND approved_by IS NULL)
        AND NOT EXISTS(SELECT 1 FROM football_markets WHERE fixture_id=f.id) RETURNING id`,[start,id,user.id]);
      check(result.rowCount,"Only your upcoming matches without approved markets can be moved.",403);
    }else{
      check(b.action==="create","Only scheduling is available.",403);
      check((await c.query("SELECT 1 FROM football_settings WHERE enabled AND id=1")).rowCount,"Football is currently disabled.");
      const country=label(b.country),home=label(b.home),away=label(b.away);
      check(home.toLowerCase()!==away.toLowerCase(),"Choose two different teams.");
      const league=await team(c,true,label(b.league),country,b.logo);
      const h=await team(c,false,home,country,b.home_logo),a=await team(c,false,away,country,b.away_logo);
      check(!(await c.query("SELECT 1 FROM football_fixtures WHERE home_team_id=$1 AND away_team_id=$2 AND starts_at=$3",[h,a,start])).rowCount,"This match already exists.");
      const review=generateMarkets();
      if(b.generate){
        check(Array.isArray(b.review)&&b.review.length===review.length,"Reload the market list.");
        review.forEach((line,i)=>{
          const price=b.review[i];
          check(price?.key===line.key&&price.name===line.name&&Number.isFinite(price.odds)&&price.odds>1&&price.odds<100000&&+price.odds.toFixed(4)===price.odds,"Check the market prices.");
          line.odds=price.odds;
        });
      }
      id=(await c.query(`INSERT INTO football_fixtures(league_id,home_team_id,away_team_id,starts_at,source,published,automatic,
        extra,extra1,ht_minutes,home_score,away_score,max_stake,max_payout)
        VALUES($1,$2,$3,$4,'custom',false,false,$5,$6,$7,0,0,$8,$9) RETURNING id`,
        [league,h,a,start,number(b.extra,60),number(b.extra1,30),number(b.ht_minutes,60),limit(b.max_stake),limit(b.max_payout)])).rows[0].id;
      await c.query("INSERT INTO partner_schedule(fixture_id,partner_id,review) VALUES($1,$2,$3)",[id,user.id,JSON.stringify(review)]);
    }
    await audit(c,"partner:"+user.id,b.action,id);
    return {id};
  });
}
export function fixtureRouter(db:Pool){
  const r=Router();
  r.all("/",async(req,res,next)=>{
    res.setHeader("Cache-Control","no-store");
    try{
      check(["GET","POST"].includes(req.method),"Method not allowed.",405);
      const b=req.method==="POST"?req.body:undefined;
      const token=req.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]||"";
      res.json(b?.mode?await partnerLogin(db,b):await managePartner(db,token,b));
    }catch(e){if(e instanceof AdminError)res.status(e.status).json({message:e.message});else next(e);}
  });
  return r;
}
