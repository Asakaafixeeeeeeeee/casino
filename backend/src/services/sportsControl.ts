import type { Pool } from "pg";
import { AdminError } from "./admin.js";
import { parseTeamLogo } from "./football.js";
import { transaction,entity,label,notifySports } from "./sportsFeed.js";
import { settleSports } from "./sportsBets.js";

function check(ok:unknown,message="Check the match fields"){
  if(!ok)throw new AdminError("invalid_control",message);
}
function integer(raw:unknown,max=99){
  const n=Number(raw);
  check(Number.isInteger(n)&&n>=0&&n<=max);
  return n;
}
export async function controls(db:Pool){
  const matches=await db.query(`SELECT f.id,f.league_id,l.name league,h.name home,a.name away,f.status,f.starts_at,
    f.home_score,f.away_score,f.extra,f.source,f.automatic FROM football_fixtures f
    JOIN football_leagues l ON f.league_id=l.id JOIN football_teams h ON h.id=f.home_team_id
    JOIN football_teams a ON a.id=f.away_team_id ORDER BY f.starts_at DESC`);
  const lines=await db.query(`SELECT m.*,p.locked effective_lock,p.visible effective_visibility FROM football_markets m
    JOIN sports_prices p ON p.id=m.id ORDER BY m.market_key,m.selection`);
  return {matches:matches.rows,lines:lines.rows,rules:(await db.query("SELECT * FROM sports_rules")).rows};
}
export async function control(db:Pool,admin:string,b:Record<string,any>){
  return transaction(db,async c=>{
    let id=b.id;
    switch(b.action){
      case "wagering":
        check(typeof b.enabled==="boolean");
        await c.query("UPDATE football_settings SET wagering_enabled=$1,updated_by=$2,updated_at=now() WHERE id=1",[b.enabled,admin]);
        break;
      case "create":{
        const country=label(b.country),start=new Date(b.start);
        check(Number.isFinite(start.getTime())&&b.home!==b.away);
        const league=await entity(c,"leagues",b.league,country,"custom");
        const h=await entity(c,"teams",b.home,country,"custom");
        const a=await entity(c,"teams",b.away,country,"custom");
        if(b.logo){
          const logo=String(b.logo);
          if(logo.startsWith("https://"))check(logo.length<2048&&URL.canParse(logo));
          else parseTeamLogo(logo);
          await c.query("UPDATE football_leagues SET logo=$1 WHERE id=$2",[logo,league]);
        }
        id=(await c.query(`INSERT INTO football_fixtures(league_id,home_team_id,away_team_id,starts_at,source,
          published,automatic,extra,home_score,away_score) VALUES($1,$2,$3,$4,'custom',true,true,$5,$6,$7) RETURNING id`,
          [league,h,a,start,integer(b.extra,60),integer(b.hs),integer(b.as)])).rows[0].id;
        break;
      }
      case "score":{
        const updated=await c.query(`UPDATE football_fixtures SET home_score=$2,away_score=$3,extra=$4,
          freeze_until=now()+interval '15 seconds',updated_at=now() WHERE id=$1 AND source='custom' AND status IN ('LIVE','SCHEDULED','HALF_TIME') RETURNING id`,
          [id,integer(b.hs),integer(b.as),integer(b.extra,60)]);
        check(updated.rows.length);
        break;
      }
      case "market":{
        check(typeof b.visible==="boolean"&&typeof b.locked==="boolean");
        await c.query(`INSERT INTO sports_rules(scope,market,visible,locked) VALUES($1,$2,$3,$4)
          ON CONFLICT(scope,market) DO UPDATE SET visible=$3,locked=$4`,[label(b.scope),label(b.market),b.visible,b.locked]);
        break;
      }
      case "line":{
        const price=Number(b.price),drift=Number(b.drift??0);
        check(price>1&&price<100000&&Math.abs(drift)<=1,"Enter decimal odds above 1 and movement from -1 to 1.");
        check(typeof b.visible==="boolean"&&typeof b.locked==="boolean");
        const line=await c.query(`INSERT INTO football_markets(fixture_id,market_key,selection,odds,source,suspended,locked,visible,drift)
          VALUES($1,$2,$3,$4,'custom',false,$5,$6,$7)
          ON CONFLICT(fixture_id,market_key,selection) DO UPDATE SET manual=CASE WHEN $8 THEN null ELSE $4::numeric END,
          locked=$5,visible=$6,drift=$7,tick_at=now(),updated_at=now() WHERE football_markets.result IS NULL RETURNING id`,
          [id,label(b.market),label(b.selection),price,b.locked,b.visible,drift,!!b.reset]);
        check(line.rows.length,"Already settled");
        break;
      }
      case "result":{
        check(["WIN","LOSS","VOID","HALF_WIN","HALF_LOSS"].includes(b.result));
        const changed=await c.query(`UPDATE football_markets m SET result=$2,locked=true FROM football_fixtures f
          WHERE m.id=$1 AND m.fixture_id=f.id AND f.status='FINISHED' AND m.result IS NULL
          AND NOT EXISTS(SELECT 1 FROM sports_legs b JOIN sports_slips s ON s.id=b.slip WHERE b.line=m.id AND s.status<>'OPEN')
          RETURNING m.id`,[id,b.result]);
        check(changed.rows.length,"Only ungraded final selections may be graded");
        break;
      }
      default:throw new AdminError("invalid_control","Unknown action");
    }
    await c.query(`INSERT INTO football_admin_activity(admin,action,entity_type,entity_id,details)
      VALUES($1,$2,'sports',$3,$4)`,[admin,b.action,id??null,JSON.stringify({...b,logo:!!b.logo})]);
    return {id,ok:true};
  });
}
export async function tickSports(db:Pool){
  const state=await db.query(`UPDATE football_fixtures SET
    status=CASE WHEN now()>=starts_at+make_interval(mins=>90+extra) THEN 'FINISHED' ELSE 'LIVE' END,updated_at=now()
    WHERE automatic AND source='custom' AND ((status='SCHEDULED' AND starts_at<=now())
    OR (status='LIVE' AND now()>=starts_at+make_interval(mins=>90+extra))) RETURNING id`);
  const prices=await db.query(`UPDATE football_markets m SET manual=greatest(1.01,least(99999,coalesce(manual,m.odds)+drift)),
    tick_at=now(),updated_at=now() FROM sports_prices p,football_fixtures f
    WHERE m.id=p.id AND f.id=m.fixture_id AND m.drift<>0 AND f.status='LIVE' AND p.visible AND NOT p.locked
    AND m.tick_at<=now()-interval '15 seconds' RETURNING m.id`);
  if(state.rows.length||prices.rows.length)notifySports();
  await settleSports(db);
}
