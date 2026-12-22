import {refreshHouse,checkResults} from "./houseFootball.js";
import type { Pool,PoolClient } from "pg";
import { Server } from "socket.io";
import type { Server as Http } from "node:http";
import { AdminError } from "./admin.js";

let io:Server|undefined;
export function notifySports(){io?.emit("football:update");}
export async function transaction<T>(db:Pool,fn:(c:PoolClient)=>Promise<T>){
  const c=await db.connect();
  try{
    await c.query("BEGIN");
    const result=await fn(c);
    await c.query("COMMIT");
    notifySports();
    return result;
  }catch(e){await c.query("ROLLBACK");throw e;}
  finally{c.release();}
}
export function label(x:unknown){
  if(typeof x!=="string"||!x.trim()||x.length>120)throw new AdminError("invalid_label","Enter a name up to 120 characters");
  return x.trim();
}
export async function entity(c:PoolClient,kind:"teams"|"leagues",name:string,country:string,source:string,providerId?:string){
  const table="football_"+kind;
  if(providerId){
    const found=await c.query(`UPDATE ${table} SET name=$1,country=$2 WHERE source=$3 AND provider_id=$4 RETURNING id`,[name,country,source,providerId]);
    if(found.rowCount)return found.rows[0].id;
  }
  return (await c.query(`INSERT INTO ${table}(name,country,source,provider_id) VALUES($1,$2,$3,$4)
    ON CONFLICT(source,country,name) DO UPDATE SET provider_id=coalesce(${table}.provider_id,excluded.provider_id) RETURNING id`,
    [label(name),label(country),source,providerId??null])).rows[0].id;
}
type Row=Record<string,any>;
const statuses:Record<string,string>={PENDING:"SCHEDULED",UPCOMING:"SCHEDULED",PREMATCH:"SCHEDULED",NS:"SCHEDULED",INPLAY:"LIVE",IN_PLAY:"LIVE",HT:"HALF_TIME",FT:"FINISHED",ENDED:"FINISHED",CANCELED:"CANCELLED"};
export function normalizeFeed(payload:Row,phase:string){
  const root=payload.data??payload;
  const rows:Row[]=Array.isArray(root)?root:root.events??root.fixtures??root.tournaments?.flatMap((t:Row)=>t.events.map((e:Row)=>({...e,tournament:t})));
  if(!Array.isArray(rows))throw Error("Missing feed events");
  return rows.map(e=>{
    const tournament=e.tournament??e.sport?.category?.tournament??e.league;
    const start=e.estimateStartTime??e.startTime??e.starts_at;
    const time=new Date(Number(start)?Number(start)*(Number(start)<1e11?1000:1):start);
    const id=e.eventId??e.id;
    if(!id||!Number.isFinite(time.getTime()))throw Error("Missing event ID or kickoff");
    const state=String(e.statusStr??e.status??phase).toUpperCase().replace(/[ -]/g,"_");
    const status=statuses[state]??state;
    const score=String(e.setScore??e.score??"").split(/[:-]/);
    const [min,sec]=String(e.matchTime??e.minute??0).split(":");
    const seconds=Number(e.seconds??(Number(min)*60+Number(sec??0)));
    const markets=(e.markets??[]).flatMap((m:Row)=>(m.outcomes??m.selections??[]).map((o:Row)=>{
      const key=label(m.desc??m.name??m.key);
      const line=m.specifier??m.specifiers??m.line;
      const active=(v:unknown)=>[1,"1","ACTIVE","OPEN",true].includes(v as string);
      return {key:line!=null&&line!==""?key+" "+line:key,name:label(o.desc??o.name??o.selection),
        odds:Number(o.odds??o.price),id:String(o.id??o.outcomeId??o.name),
        suspended:!!(m.suspended||o.suspended||e.suspended)||!active(m.status??m.active)||!active(o.active??o.status),
        result:["WIN","LOSS","VOID","HALF_WIN","HALF_LOSS"].includes(o.result)?o.result:null};
    }));
    return {id:String(id),time,league:label(tournament?.name??tournament),leagueId:tournament?.id,
      country:label(e.country??e.sport?.category?.name??tournament?.category?.name??"International"),
      home:label(e.homeTeamName??e.homeTeam?.name??e.home),away:label(e.awayTeamName??e.awayTeam?.name??e.away),
      homeId:e.homeTeamId,awayId:e.awayTeamId,status,seconds:Number.isInteger(seconds)?seconds:0,
      hs:e.homeScore??e.home_score??(score[0]||null),as:e.awayScore??e.away_score??(score[1]||null),markets};
  });
}
export async function syncFeed(db:Pool,payload:Row,phase:string){
  const events=normalizeFeed(payload,phase);
  if(!events.length)return;
  await transaction(db,async c=>{
    for(const e of events){
      const league=await entity(c,"leagues",e.league,e.country,"provider",e.leagueId);
      const h=await entity(c,"teams",e.home,e.country,"provider",e.homeId);
      const a=await entity(c,"teams",e.away,e.country,"provider",e.awayId);
      const f=(await c.query(`INSERT INTO football_fixtures AS f(league_id,home_team_id,away_team_id,starts_at,status,elapsed,home_score,away_score,source,provider_id,published,feed_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,'provider',$9,true,now())
        ON CONFLICT(source,provider_id) DO UPDATE SET league_id=$1,home_team_id=$2,away_team_id=$3,starts_at=$4,status=$5,elapsed=$6,
        freeze_until=CASE WHEN (f.home_score,f.away_score) IS DISTINCT FROM (excluded.home_score,excluded.away_score) THEN now()+interval '15 seconds' ELSE f.freeze_until END,
        home_score=$7,away_score=$8,feed_at=now(),updated_at=now()
        WHERE f.status NOT IN ('FINISHED','CANCELLED') AND NOT (f.status IN ('LIVE','HALF_TIME') AND excluded.status='SCHEDULED')
        RETURNING id`,[league,h,a,e.time,e.status,e.seconds,e.hs,e.as,e.id])).rows[0];
      if(!f)continue;
      await c.query("UPDATE football_markets SET suspended=true WHERE fixture_id=$1 AND source='provider'",[f.id]);
      for(const m of e.markets){
        if(!(m.odds>1&&m.odds<100000))continue;
        await c.query(`INSERT INTO football_markets(fixture_id,market_key,selection,odds,source,provider_id,suspended,result)
          VALUES($1,$2,$3,$4,'provider',$5,$6,$7) ON CONFLICT(fixture_id,market_key,selection)
          DO UPDATE SET odds=$4,suspended=$6,result=coalesce(football_markets.result,$7),updated_at=now()
          WHERE football_markets.source='provider'`,[f.id,m.key,m.name,m.odds,m.id,m.suspended,e.status==="FINISHED"?m.result:null]);
      }
    }
  });
}
export function startSports(db:Pool,http:Http,tick:()=>Promise<void>){
  io=new Server(http,{path:"/api/football-io",cors:{origin:"*"}});
  const run=(fn:()=>Promise<void>,ms:number)=>{
    let busy=false;
    async function once(){
      if(busy)return;
      busy=true;
      try{await fn();}catch(e){console.error("Football update failed",(e as Error).name);}
      finally{busy=false;}
    }
    void once();setInterval(once,ms).unref();
  };
  run(tick,1000);
  const sm=process.env.SPORTMONKS_API_TOKEN?.trim();
  if(sm){
    run(()=>refreshHouse(db,sm),12000);
    run(()=>checkResults(db,sm),120000);
  }
  for(const phase of ["LIVE","PENDING"]){
    const url=process.env["SPORTYBET_"+phase+"_URL"];
    if(!url?.startsWith("https://"))continue;
    run(async()=>{
      const token=process.env.SPORTYBET_FEED_TOKEN;
      const res=await fetch(url,{headers:token?{Authorization:"Bearer "+token}:{},redirect:"error",signal:AbortSignal.timeout(8000)});
      if(!res.ok)throw Error("Feed unavailable");
      await syncFeed(db,await res.json() as Row,phase);
    },10000);
  }
}
