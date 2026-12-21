import type { Pool,PoolClient } from "pg";
import { AdminError } from "./admin.js";
import { parseTeamLogo } from "./football.js";
import { transaction,entity,label,notifySports } from "./sportsFeed.js";
import { settleSports,notifyStakers } from "./sportsBets.js";
import { generateMarkets } from "./sportsMarkets.js";

function check(ok:unknown,message="Check the match fields"):asserts ok{
  if(!ok)throw new AdminError("invalid_control",message);
}
function integer(raw:unknown,max=99,fallback?:number){
  if((raw===undefined||raw==="")&&fallback!==undefined)return fallback;
  const n=Number(raw);
  check(Number.isInteger(n)&&n>=0&&n<=max);
  return n;
}
function money(raw:unknown){
  if(raw===undefined||raw===null||raw==="")return null;
  const n=Number(raw);
  check(Number.isFinite(n)&&n>0&&n<=1000000,"Enter an amount above 0");
  return Math.round(n*100)/100;
}
function logo(raw:unknown){
  if(!raw)return null;
  const value=String(raw);
  if(value.startsWith("https://")){check(value.length<2048&&URL.canParse(value),"Enter a valid https logo URL");return {url:value};}
  return {data:parseTeamLogo(value).dataUrl};
}
const EVENTS=["GOAL","OWN_GOAL","PENALTY","PENALTY_MISSED","YELLOW_CARD","RED_CARD","FOUL","CORNER","VAR"];
const FREEZE=["GOAL","OWN_GOAL","PENALTY","PENALTY_MISSED","RED_CARD","VAR"];
const PUSH:Record<string,string>={GOAL:"GOAL!",OWN_GOAL:"Own goal!",PENALTY:"Penalty scored!",PENALTY_MISSED:"Penalty missed",
  RED_CARD:"Red card",FOUL:"Foul",VAR:"VAR check"};
type Push={fixture:string;title:string;body:string};
const minuteOf=(s:number,half:number)=>{const m=Math.floor(s/60)+1;return half===1&&m>45?"45+"+(m-45):m>90?"90+"+(m-90):String(m);};

async function match(c:PoolClient,id:string){
  const m=(await c.query(`SELECT f.*,sports_seconds(f) seconds,h.name home,a.name away FROM football_fixtures f
    JOIN football_teams h ON h.id=f.home_team_id JOIN football_teams a ON a.id=f.away_team_id WHERE f.id=$1 FOR UPDATE OF f`,[id])).rows[0];
  check(m,"Match not found");
  return m;
}
const line=(m:Record<string,any>)=>`${m.home} ${m.home_score??0}-${m.away_score??0} ${m.away}`;
async function seed(c:PoolClient,id:string,review?:unknown){
  const lines=generateMarkets();
  if(review!==undefined){
    check(Array.isArray(review)&&review.length===lines.length,"Reload the full market list before publishing.");
    for(const [i,line] of lines.entries()){
      const item=(review as any[])[i];
      check(item?.key===line.key&&item.name===line.name&&Number.isFinite(item.odds)&&item.odds>1&&item.odds<100000
        && Number(item.odds.toFixed(4))===item.odds,"Check all market selections and decimal odds.");
      line.odds=item.odds;
    }
  }
  for(const l of lines)
    await c.query(`INSERT INTO football_markets(fixture_id,market_key,selection,odds,source,suspended)
      VALUES($1,$2,$3,$4,'custom',false) ON CONFLICT(fixture_id,market_key,selection) DO NOTHING`,[id,l.key,l.name,l.odds]);
}
async function exposure(db:Pool){
  return (await db.query(`SELECT b.line,count(*)::int bets,sum(s.stake)::numeric(14,2) staked,sum(s.potential)::numeric(14,2) liability
    FROM sports_legs b JOIN sports_slips s ON s.id=b.slip WHERE s.status='OPEN' GROUP BY b.line`)).rows;
}
export async function controls(db:Pool){
  const matches=await db.query(`SELECT f.id,f.league_id,l.name league,l.logo league_logo,h.name home,a.name away,f.status,f.starts_at,
    f.home_score,f.away_score,f.extra,f.extra1,f.ht_minutes,f.ht_until,f.half,f.clock_at IS NOT NULL running,sports_seconds(f) seconds,
    f.source,f.automatic,f.published,f.max_stake,f.max_payout,l.country,
    coalesce(h.logo_url,CASE WHEN h.logo_data_url IS NOT NULL THEN '/api/football/teams/'||h.id||'/logo' END) home_logo,
    coalesce(a.logo_url,CASE WHEN a.logo_data_url IS NOT NULL THEN '/api/football/teams/'||a.id||'/logo' END) away_logo
    FROM football_fixtures f JOIN football_leagues l ON f.league_id=l.id JOIN football_teams h ON h.id=f.home_team_id
    JOIN football_teams a ON a.id=f.away_team_id ORDER BY (f.status IN ('LIVE','HALF_TIME')) DESC,f.starts_at DESC LIMIT 400`);
  const lines=await db.query(`SELECT m.*,p.locked effective_lock,p.visible effective_visibility FROM football_markets m
    JOIN sports_prices p ON p.id=m.id JOIN football_fixtures f ON f.id=m.fixture_id
    WHERE f.starts_at>now()-interval '14 days' OR f.status IN ('LIVE','HALF_TIME','SCHEDULED') ORDER BY m.market_key,m.selection`);
  const events=await db.query(`SELECT e.* FROM sports_events e JOIN football_fixtures f ON f.id=e.fixture_id
    WHERE f.starts_at>now()-interval '14 days' ORDER BY e.id`);
  return {preview:generateMarkets(),matches:matches.rows,lines:lines.rows,events:events.rows,exposure:await exposure(db),
    replays:(await db.query(`SELECT id,schedule FROM scripted_replays WHERE starts_at > now()-interval '24 hours' ORDER BY starts_at`)).rows,
    rules:(await db.query("SELECT * FROM sports_rules")).rows};
}
export async function control(db:Pool,admin:string,b:Record<string,any>){
  const pushes:Push[]=[];
  const result=await transaction(db,async c=>{
    let id=b.id;
    const custom=async()=>{const m=await match(c,id);check(m.source==="custom","Only custom matches are controlled here");return m;};
    switch(b.action){
      case "publish_replay":{
        const home=label(b.home),away=label(b.away),{start,extra,pause,goals}=b;
        check(home!==away&&home.length<=48&&away.length<=48,"Enter two different teams.");
        check(Number.isSafeInteger(start)&&start>Date.now()-86400000&&start<=8640000000000000,"Check the replay kickoff.");
        check(Number.isInteger(extra)&&Number.isInteger(pause)&&extra>=0&&extra<=60&&pause>=0&&pause<=60);
        check(Array.isArray(goals)&&goals.length<=50&&goals.every(g=>Array.isArray(g)&&g.length===2&&
          Number.isInteger(g[0])&&g[0]>=1&&g[0]<=90+extra&&["home","away"].includes(g[1])),"Check goal times and teams.");
        check((await c.query('SELECT enabled FROM football_settings WHERE id=1')).rows[0]?.enabled,"Enable Football before publishing.");
        const published=await c.query(`INSERT INTO scripted_replays(starts_at,schedule) VALUES ($1,$2)
          ON CONFLICT DO NOTHING RETURNING id`,[new Date(start),JSON.stringify({home,away,start,extra,pause,goals})]);
        check(published.rows.length,"A replay already exists for these teams at this kickoff.");
        id=published.rows[0].id;
        break;
      }
      case "remove_replay":
        check((await c.query('DELETE FROM scripted_replays WHERE id=$1 RETURNING id',[id])).rows.length,"Replay not found.");
        break;
      case "wagering":
        check(typeof b.enabled==="boolean");
        await c.query("UPDATE football_settings SET wagering_enabled=$1,updated_by=$2,updated_at=now() WHERE id=1",[b.enabled,admin]);
        break;
      case "create":{
        const country=label(b.country),start=new Date(b.start);
        check(Number.isFinite(start.getTime())&&label(b.home)!==label(b.away),"Enter a kickoff time and two different teams");
        const league=await entity(c,"leagues",b.league,country,"custom");
        const h=await entity(c,"teams",b.home,country,"custom");
        const a=await entity(c,"teams",b.away,country,"custom");
        const badge=logo(b.logo);
        if(badge)await c.query("UPDATE football_leagues SET logo=$1 WHERE id=$2",[badge.url??badge.data,league]);
        for(const [team,raw] of [[h,b.home_logo],[a,b.away_logo]]){
          const x=logo(raw);
          if(x)await c.query("UPDATE football_teams SET logo_url=$2,logo_data_url=coalesce($3,logo_data_url) WHERE id=$1",[team,x.url??null,x.data??null]);
        }
        id=(await c.query(`INSERT INTO football_fixtures(league_id,home_team_id,away_team_id,starts_at,source,
          published,automatic,extra,extra1,ht_minutes,home_score,away_score,max_stake,max_payout)
          VALUES($1,$2,$3,$4,'custom',true,true,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [league,h,a,start,integer(b.extra,60,4),integer(b.extra1,30,2),integer(b.ht_minutes,60,15),0,0,
           money(b.max_stake),money(b.max_payout)])).rows[0].id;
        if(b.generate!==false)await seed(c,id,b.review);
        if(b.correct_price!=null && b.correct_price!==""){
          const price=Number(b.correct_price);
          check(price>1 && price<100000 && /^(?:[0-4]-[0-4]|Other)$/.test(b.correct_pick),"Choose a correct score and enter decimal odds above 1.");
          await c.query(`INSERT INTO football_markets(fixture_id,market_key,selection,odds,source,suspended,locked,visible,drift)
            VALUES($1,'Correct Score',$2,$3,'custom',false,false,true,0)
            ON CONFLICT(fixture_id,market_key,selection) DO UPDATE SET manual=EXCLUDED.odds,drift=0`,[id,b.correct_pick,price]);
        }
        break;
      }
      case "generate":await custom();await seed(c,id);break;
      case "copy":{
        const m=await custom(),start=new Date(b.start),times=integer(b.repeat,52,1),every=integer(b.every,30,7);
        check(Number.isFinite(start.getTime()),"Enter the new kickoff time");
        const ids=[];
        for(let i=0;i<times;i++){
          const copy=(await c.query(`INSERT INTO football_fixtures(league_id,home_team_id,away_team_id,starts_at,source,published,automatic,
            extra,extra1,ht_minutes,home_score,away_score,max_stake,max_payout,match_type,description)
            SELECT league_id,home_team_id,away_team_id,$2,'custom',true,true,extra,extra1,ht_minutes,0,0,max_stake,max_payout,match_type,description
            FROM football_fixtures WHERE id=$1 RETURNING id`,[m.id,new Date(start.getTime()+i*every*86400000)])).rows[0].id;
          await seed(c,copy);
          ids.push(copy);
        }
        id=ids[0];
        break;
      }
      case "score":{
        const m=await custom();
        check(["LIVE","SCHEDULED","HALF_TIME"].includes(m.status),"This match is over");
        const hs=m.status==="SCHEDULED"?0:integer(b.hs),as=m.status==="SCHEDULED"?0:integer(b.as);
        await c.query(`UPDATE football_fixtures SET home_score=$2,away_score=$3,extra=$4,extra1=$5,ht_minutes=$6,
          freeze_until=CASE WHEN (home_score,away_score) IS DISTINCT FROM ($2::int,$3::int) THEN now()+interval '15 seconds' ELSE freeze_until END,
          updated_at=now() WHERE id=$1`,[id,hs,as,integer(b.extra,60,m.extra),integer(b.extra1,30,m.extra1),integer(b.ht_minutes,60,m.ht_minutes)]);
        if(hs!==m.home_score||as!==m.away_score)pushes.push({fixture:id,title:"Score update",body:line({...m,home_score:hs,away_score:as})});
        break;
      }
      case "event":{
        const m=await custom();
        check(m.status==="LIVE"||m.status==="HALF_TIME","Events can only be added to a live match");
        check(EVENTS.includes(b.kind)&&["home","away"].includes(b.team),"Choose an event and a team");
        const player=b.player?label(b.player):null;
        const minute=b.minute!==undefined&&b.minute!==""?integer(b.minute,150):Math.floor(Number(m.seconds)/60)+1;
        check(minute>=1,"Minute must be 1 or higher");
        await c.query("INSERT INTO sports_events(fixture_id,kind,team,player,minute) VALUES($1,$2,$3,$4,$5)",[id,b.kind,b.team,player,minute]);
        const scorer=b.kind==="OWN_GOAL"?(b.team==="home"?"away":"home"):b.team;
        if(["GOAL","OWN_GOAL","PENALTY"].includes(b.kind))
          await c.query(`UPDATE football_fixtures SET ${scorer}_score=coalesce(${scorer}_score,0)+1,updated_at=now() WHERE id=$1`,[id]);
        if(FREEZE.includes(b.kind))await c.query("UPDATE football_fixtures SET freeze_until=now()+interval '20 seconds',updated_at=now() WHERE id=$1",[id]);
        const after=await match(c,id);
        const shownMin=b.minute!==undefined&&b.minute!==""?String(minute):minuteOf(Number(m.seconds),m.half);
        if(PUSH[b.kind])pushes.push({fixture:id,title:PUSH[b.kind]+" "+shownMin+"'",
          body:line(after)+" · "+(b.team==="home"?m.home:m.away)+(player?" ("+player+")":"")});
        break;
      }
      case "undo":{
        const m=await custom();
        check(m.status==="LIVE"||m.status==="HALF_TIME","This match is over");
        const e=(await c.query("DELETE FROM sports_events WHERE id=(SELECT max(id) FROM sports_events WHERE fixture_id=$1) RETURNING *",[id])).rows[0];
        check(e,"No events to undo");
        const scorer=e.kind==="OWN_GOAL"?(e.team==="home"?"away":"home"):e.team;
        if(["GOAL","OWN_GOAL","PENALTY"].includes(e.kind))
          await c.query(`UPDATE football_fixtures SET ${scorer}_score=greatest(0,${scorer}_score-1),freeze_until=now()+interval '15 seconds' WHERE id=$1`,[id]);
        break;
      }
      case "pause":{
        const m=await custom();check(m.status==="LIVE"&&m.clock_at,"The clock is not running");
        await c.query("UPDATE football_fixtures SET clock_base=sports_seconds(football_fixtures),clock_at=null,updated_at=now() WHERE id=$1",[id]);
        pushes.push({fixture:id,title:"Match paused",body:line(m)});
        break;
      }
      case "resume":{
        const m=await custom();check(m.status==="LIVE"&&!m.clock_at,"The clock is already running");
        await c.query("UPDATE football_fixtures SET clock_at=now(),updated_at=now() WHERE id=$1",[id]);
        break;
      }
      case "kickoff":{
        const m=await custom();check(m.status==="SCHEDULED","Only a pending match can kick off");
        await c.query("UPDATE football_fixtures SET starts_at=now(),updated_at=now() WHERE id=$1",[id]);
        break;
      }
      case "halftime":{
        const m=await custom();check(m.status==="LIVE"&&m.half===1,"Half time is only in the first half");
        await c.query(`UPDATE football_fixtures SET status='HALF_TIME',clock_base=2700,clock_at=null,ht_home=home_score,ht_away=away_score,
          ht_until=now()+make_interval(mins=>ht_minutes),updated_at=now() WHERE id=$1`,[id]);
        pushes.push({fixture:id,title:"Half time",body:line(m)});
        break;
      }
      case "second_half":{
        const m=await custom();check(m.status==="HALF_TIME","Start the second half from half time");
        await c.query("UPDATE football_fixtures SET status='LIVE',half=2,clock_base=2700,clock_at=now(),ht_until=null,updated_at=now() WHERE id=$1",[id]);
        pushes.push({fixture:id,title:"Second half started",body:line(m)});
        break;
      }
      case "end":{
        const m=await custom();check(["LIVE","HALF_TIME"].includes(m.status),"Only a live match can end");
        await c.query(`UPDATE football_fixtures SET status='FINISHED',clock_base=sports_seconds(football_fixtures),clock_at=null,
          ht_home=coalesce(ht_home,home_score),ht_away=coalesce(ht_away,away_score),updated_at=now() WHERE id=$1`,[id]);
        pushes.push({fixture:id,title:"Full time",body:line(m)});
        break;
      }
      case "cancel":case "postpone":{
        const m=await custom();check(!["FINISHED","CANCELLED","POSTPONED"].includes(m.status),"This match is already closed");
        await c.query("UPDATE football_fixtures SET status=$2,clock_at=null,updated_at=now() WHERE id=$1",[id,b.action==="cancel"?"CANCELLED":"POSTPONED"]);
        pushes.push({fixture:id,title:b.action==="cancel"?"Match abandoned":"Match postponed",body:`${m.home} v ${m.away}: your stake on this match is refunded.`});
        break;
      }
      case "reschedule":{
        const m=await custom(),start=new Date(b.start);
        check(m.status==="SCHEDULED"&&Number.isFinite(start.getTime()),"Only a pending match can be moved");
        await c.query("UPDATE football_fixtures SET starts_at=$2,updated_at=now() WHERE id=$1",[id,start]);
        break;
      }
      case "delete":{
        const m=await custom();
        const bets=(await c.query(`SELECT 1 FROM sports_legs b JOIN football_markets x ON x.id=b.line WHERE x.fixture_id=$1 LIMIT 1`,[id])).rows.length;
        if(bets){
          check(!["FINISHED"].includes(m.status),"A finished match with bets cannot be deleted");
          await c.query("UPDATE football_fixtures SET status='CANCELLED',published=false,clock_at=null,updated_at=now() WHERE id=$1",[id]);
        }else{
          await c.query("DELETE FROM football_markets WHERE fixture_id=$1",[id]);
          await c.query("DELETE FROM sports_rules WHERE scope=$1",[id]);
          await c.query("DELETE FROM football_fixtures WHERE id=$1",[id]);
        }
        break;
      }
      case "limits":{
        if(b.line){
          await c.query("UPDATE football_markets SET max_stake=$2,max_payout=$3 WHERE id=$1",[b.line,money(b.max_stake),money(b.max_payout)]);
        }else await c.query("UPDATE football_fixtures SET max_stake=$2,max_payout=$3 WHERE id=$1",[id,money(b.max_stake),money(b.max_payout)]);
        break;
      }
      case "logos":{
        const m=await match(c,id);
        const badge=logo(b.logo);
        if(badge)await c.query("UPDATE football_leagues SET logo=$1 WHERE id=$2",[badge.url??badge.data,m.league_id]);
        for(const [team,raw] of [[m.home_team_id,b.home_logo],[m.away_team_id,b.away_logo]]){
          const x=logo(raw);
          if(x)await c.query("UPDATE football_teams SET logo_url=$2,logo_data_url=coalesce($3,logo_data_url) WHERE id=$1",[team,x.url??null,x.data??null]);
        }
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
        const row=await c.query(`INSERT INTO football_markets(fixture_id,market_key,selection,odds,source,suspended,locked,visible,drift)
          VALUES($1,$2,$3,$4,'custom',false,$5,$6,$7)
          ON CONFLICT(fixture_id,market_key,selection) DO UPDATE SET manual=CASE WHEN $8 THEN null ELSE $4::numeric END,
          locked=$5,visible=$6,drift=$7,tick_at=now(),updated_at=now() WHERE football_markets.result IS NULL RETURNING id`,
          [id,label(b.market),label(b.selection),price,b.locked,b.visible,drift,!!b.reset]);
        check(row.rows.length,"Already settled");
        break;
      }
      case "remove_line":{
        const used=(await c.query("SELECT 1 FROM sports_legs WHERE line=$1 LIMIT 1",[b.line])).rows.length;
        if(used)await c.query("UPDATE football_markets SET visible=false,locked=true WHERE id=$1",[b.line]);
        else await c.query("DELETE FROM football_markets WHERE id=$1 AND fixture_id=$2",[b.line,id]);
        break;
      }
      case "result":{
        check(["WIN","LOSS","VOID","HALF_WIN","HALF_LOSS"].includes(b.result));
        const changed=await c.query(`UPDATE football_markets m SET result=$2,locked=true FROM football_fixtures f
          WHERE m.id=$1 AND m.fixture_id=f.id AND f.status='FINISHED' AND m.result IS NULL
          AND NOT EXISTS(SELECT 1 FROM sports_legs b JOIN sports_slips s ON s.id=b.slip WHERE b.line=m.id AND s.status<>'OPEN')
          RETURNING m.id`,[b.line??id,b.result]);
        check(changed.rows.length,"Only ungraded final selections may be graded");
        break;
      }
      case "winner":{
        // grade a whole market at once: the chosen selection wins, every other selection in it loses
        await match(c,id);
        const changed=await c.query(`UPDATE football_markets m SET result=CASE WHEN m.selection=$3 THEN 'WIN' ELSE 'LOSS' END,locked=true
          FROM football_fixtures f WHERE m.fixture_id=$1 AND m.market_key=$2 AND f.id=m.fixture_id AND f.status='FINISHED' AND m.result IS NULL
          RETURNING m.id`,[id,label(b.market),label(b.selection)]);
        check(changed.rows.length,"Choose an ungraded market on a finished match");
        break;
      }
      default:throw new AdminError("invalid_control","Unknown action");
    }
    await c.query(`INSERT INTO football_admin_activity(admin,action,entity_type,entity_id,details)
      VALUES($1,$2,'sports',$3,$4)`,[admin,b.action,id??null,JSON.stringify({...b,logo:!!b.logo,home_logo:!!b.home_logo,away_logo:!!b.away_logo})]);
    return {id,ok:true};
  });
  notifySports();
  for(const p of pushes)void notifyStakers(db,p.fixture,p.title,p.body);
  if(["cancel","postpone","delete","end","winner","result"].includes(b.action))await settleSports(db);
  return result;
}
export async function tickSports(db:Pool){
  const names=`(SELECT h.name FROM football_teams h WHERE h.id=f.home_team_id) home,(SELECT a.name FROM football_teams a WHERE a.id=f.away_team_id) away,f.home_score,f.away_score`;
  const changes:{fixture:string;title:string;body:string}[]=[];
  const run=async(sql:string,title:string)=>{
    for(const r of (await db.query(sql)).rows)changes.push({fixture:r.id,title,body:line(r)});
  };
  await run(`UPDATE football_fixtures f SET status='LIVE',half=1,clock_base=0,clock_at=starts_at,
    home_score=0,away_score=0,updated_at=now()
    WHERE automatic AND source='custom' AND status='SCHEDULED' AND starts_at<=now() RETURNING f.id,${names}`,"Kick-off");
  await run(`UPDATE football_fixtures f SET status='HALF_TIME',clock_base=2700,clock_at=null,ht_home=home_score,ht_away=away_score,
    ht_until=now()+make_interval(mins=>ht_minutes),updated_at=now()
    WHERE automatic AND source='custom' AND status='LIVE' AND half=1 AND clock_at IS NOT NULL AND sports_seconds(f)>=(45+extra1)*60
    RETURNING f.id,${names}`,"Half time");
  await run(`UPDATE football_fixtures f SET status='LIVE',half=2,clock_base=2700,clock_at=now(),ht_until=null,updated_at=now()
    WHERE automatic AND source='custom' AND status='HALF_TIME' AND ht_until<=now() RETURNING f.id,${names}`,"Second half started");
  await run(`UPDATE football_fixtures f SET status='FINISHED',clock_base=sports_seconds(f),clock_at=null,updated_at=now()
    WHERE automatic AND source='custom' AND status='LIVE' AND half=2 AND clock_at IS NOT NULL AND sports_seconds(f)>=(90+extra)*60
    RETURNING f.id,${names}`,"Full time");
  const prices=await db.query(`UPDATE football_markets m SET manual=greatest(1.01,least(99999,coalesce(manual,m.odds)+drift)),
    tick_at=now(),updated_at=now() FROM sports_prices p,football_fixtures f
    WHERE m.id=p.id AND f.id=m.fixture_id AND m.drift<>0 AND f.status='LIVE' AND p.visible AND NOT p.locked
    AND m.tick_at<=now()-interval '15 seconds' RETURNING m.id`);
  if(changes.length||prices.rows.length)notifySports();
  for(const ch of changes)void notifyStakers(db,ch.fixture,ch.title,ch.body);
  await settleSports(db);
}
