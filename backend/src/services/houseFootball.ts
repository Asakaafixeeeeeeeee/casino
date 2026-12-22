import type {Pool} from "pg";
import {sportmonksFeed} from "./sportmonks.js";

type Game=Awaited<ReturnType<typeof sportmonksFeed>>["fixtures"][number];
// These lines can be graded from the regulation score alone.
const supported=/^(1X2|Double Chance|Draw No Bet|BTTS|Correct Score|Odd\/Even|Winning margin|(?:Home|Away) (?:clean sheet|win to nil|goals odd\/even)|(?:Asian|European) Handicap [+-]?\d+(?:\.5)?|(?:Over\/Under|Home goals|Away goals) \d+\.5)$/;
export async function publishHouse(db:Pool, games:Game[], observed:Date){
  const fixtures=games.filter(f=>f.status==="SCHEDULED" && Date.parse(f.starts_at)>Date.now()
    && /^sm-\d+$/.test(f.id) && f.homeId>0 && f.awayId>0 && f.home_team!==f.away_team)
    .map(f=>({ref:f.id,country:f.country||"International",league:f.league,home:f.home_team,away:f.away_team,
      identity:[f.homeId,f.awayId].join("/"),kickoff:f.starts_at,
      prices:f.markets.filter(m=>supported.test(m.key)&&!m.locked&&m.odds!==null&&m.odds>1)}))
    .filter(f=>f.prices.length);
  if(!fixtures.length)return;
  const c=await db.connect();
  try{
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(hashtext('house-football'))");
    await c.query(`CREATE TEMP TABLE house_input ON COMMIT DROP AS
      SELECT * FROM jsonb_to_recordset($1::jsonb) AS i(ref text,country text,league text,home text,away text,
      identity text,kickoff timestamptz,prices jsonb)`,[JSON.stringify(fixtures)]);
    await c.query(`INSERT INTO football_leagues(source,country,name)
      SELECT DISTINCT 'provider',country,league FROM house_input ON CONFLICT DO NOTHING`);
    await c.query(`INSERT INTO football_teams(source,country,name)
      SELECT 'provider',country,home FROM house_input UNION SELECT 'provider',country,away FROM house_input
      ON CONFLICT DO NOTHING`);
    await c.query(`INSERT INTO football_fixtures AS f(league_id,home_team_id,away_team_id,starts_at,status,source,provider_id,published,feed_at,description)
      SELECT l.id,h.id,a.id,i.kickoff,'SCHEDULED','provider',i.ref,true,$1,i.identity FROM house_input i
      JOIN football_leagues l ON l.source='provider' AND l.country=i.country AND l.name=i.league
      JOIN football_teams h ON h.source='provider' AND h.country=i.country AND h.name=i.home
      JOIN football_teams a ON a.source='provider' AND a.country=i.country AND a.name=i.away
      ON CONFLICT(source,provider_id) DO UPDATE SET feed_at=excluded.feed_at,starts_at=excluded.starts_at
      WHERE f.status='SCHEDULED' AND f.description=excluded.description AND f.home_team_id=excluded.home_team_id
        AND f.away_team_id=excluded.away_team_id AND f.feed_at<=excluded.feed_at AND f.starts_at>now()`,[observed]);
    await c.query(`CREATE TEMP TABLE house_lines ON COMMIT DROP AS
      SELECT f.id AS fixture_id,p.key,p.name,p.odds FROM house_input i JOIN football_fixtures f
        ON f.provider_id=i.ref AND f.source='provider' AND f.feed_at=$1 AND f.status='SCHEDULED'
      CROSS JOIN LATERAL jsonb_to_recordset(i.prices) AS p(key text,name text,odds numeric)`,[observed]);
    await c.query(`UPDATE football_markets m SET suspended=true WHERE m.provider_id='house' AND NOT suspended
      AND fixture_id IN (SELECT fixture_id FROM house_lines)
      AND NOT EXISTS(SELECT 1 FROM house_lines p WHERE p.fixture_id=m.fixture_id AND p.key=m.market_key AND p.name=m.selection)`);
    await c.query(`INSERT INTO football_markets AS m(fixture_id,market_key,selection,odds,source,provider_id,suspended)
      SELECT fixture_id,key,name,odds,'provider','house',false FROM house_lines
      ON CONFLICT(fixture_id,market_key,selection) DO UPDATE SET odds=excluded.odds,suspended=false,updated_at=now()
      WHERE m.provider_id='house' AND (m.suspended OR m.odds<>excluded.odds)`);
    await c.query("COMMIT");
  }catch(e){await c.query("ROLLBACK");throw e;}
  finally{c.release();}
}

type Row=Record<string,any>;
export async function recordResult(db:Pool,row:Row){
  const state=row.state?.state||row.state?.short_name;
  const cancelled=["CANCL","CANCELLED","POSTPONED","POSTP"].includes(state);
  if(!cancelled&&!["FT","AET","FT_PEN"].includes(state))return;
  const team=(side:string)=>row.participants?.find((p:Row)=>p.meta?.location===side)?.id;
  const score=(side:string)=>row.scores?.find((p:Row)=>p.description===(state==="FT"?"CURRENT":"2ND_HALF")
    && p.score?.participant===side && p.participant_id===team(side))?.score.goals;
  const h=cancelled?null:score("home"),a=cancelled?null:score("away");
  if(!cancelled&&![h,a].every(x=>Number.isInteger(x)&&x>=0&&x<=99))return;
  await db.query(`UPDATE football_fixtures SET status=$1,home_score=$2,away_score=$3,updated_at=now()
    WHERE source='provider' AND provider_id=$4 AND description=$5 AND status='SCHEDULED'
      AND (starts_at<=now() OR $1='CANCELLED')`,
    [cancelled?"CANCELLED":"FINISHED",h,a,"sm-"+row.id,team("home")+"/"+team("away")]);
}

export async function checkResults(db:Pool,token:string){
  const {rows}=await db.query(`SELECT DISTINCT f.provider_id FROM football_fixtures f
    JOIN football_markets m ON m.fixture_id=f.id JOIN sports_legs b ON b.line=m.id JOIN sports_slips s ON s.id=b.slip
    WHERE s.status='OPEN' AND f.status='SCHEDULED' AND f.provider_id ~ '^sm-[0-9]+$' AND m.provider_id='house'
    AND f.starts_at<=now()`);
  for(const {provider_id} of rows){
    const id=provider_id.slice(3);
    const res=await fetch("https://api.sportmonks.com/v3/football/fixtures/"+id+"?include=participants;scores;state",
      {headers:{Authorization:token,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(6000)});
    if(res.status===429)return;
    if(!res.ok)continue;
    const {data}=await res.json() as Row;
    if(String(data?.id)===id)await recordResult(db,data);
  }
}

export async function refreshHouse(db:Pool,token:string){
  if(!(await db.query("SELECT id FROM football_settings WHERE enabled AND wagering_enabled")).rows.length)return;
  const feed=await sportmonksFeed(token);
  await publishHouse(db,feed.fixtures,feed.observed);
}
