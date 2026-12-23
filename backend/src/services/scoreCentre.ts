import type {Pool} from "pg";
import {footballPage} from "./football.js";
import {fixtures} from "./decemberFixtures.js";

function simulated(id:string,home:string,away:string,start:string,league:string,goals:[number,string][],now:number,duration=90){
  const seconds=Math.floor((now-Date.parse(start))/1000);
  const status=seconds<0?"SCHEDULED":seconds>=duration*60?"FINISHED":"LIVE";
  const events=goals.filter((goal)=>{
    const same=goals.filter(g=>g[0]===goal[0]);
    return (goal[0]-1)*60+Math.floor(60*(same.indexOf(goal)+1)/(same.length+1))<=seconds;
  }).map(([minute,team])=>({minute,team,kind:"GOAL"}));
  const score=(side:string)=>seconds<0?null:events.filter(e=>e.team===side).length;
  return {id,league,home_team:home,away_team:away,starts_at:start,source:"simulation",country:"Simulation",status,
    home_score:score("home"),away_score:score("away"),events,seconds:Math.min(duration*60,Math.max(0,seconds)),markets:[]};
}

// A repeatable exhibition timeline keeps every viewer on the same score after a restart.
const epoch=Date.UTC(2026,11,23),dayMs=86400000;
export function exhibitions(now=Date.now(),date=now){
  const day=Math.floor((date-epoch)/dayMs);
  if(day<0)return [];
  let state=((day+1)*48271)%2147483647;
  const next=()=>((state=state*16807%2147483647)/2147483647);
  const kickoff:number[]=[];
  for(const [i,count] of [15,55,65,60,5].entries()){
    const minutes=Array.from({length:count},()=>Math.floor(next()*60)).sort((a,b)=>a-b);
    for(const m of minutes)kickoff.push(epoch+day*dayMs+((14+i)*60+m)*60000);
  }
  const order=fixtures.map((_,i)=>(i+day)%fixtures.length);
  for(let i=order.length-1;i>1;i--){
    const j=1+Math.floor(next()*i);
    [order[i],order[j]]=[order[j]!,order[i]!];
  }
  return order.map((index,slot)=>{
    const {n,home,away,league}=fixtures[index]!;
    const start=new Date(kickoff[slot]!).toISOString();
    let seed=Math.imul(n+37+day*997,2654435761)>>>0;
    const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    const goals:[number,string][]=[];
    for(let minute=1;minute<=90;minute++){
      if(random()<0.029)goals.push([minute,random()<0.53?"home":"away"]);
    }
    return {...simulated("exhibition-"+day+"-"+n,home,away,start,league,goals,now),
      simulated:true,practiceIndex:(index+day*17)%200,
      home_team_logo:"/api/football/crests/"+(2*n-1)+".svg?v=2",away_team_logo:"/api/football/crests/"+(2*n)+".svg?v=2"};
  });
}
export function publicExhibitions(now=Date.now()){
  return exhibitions(now);
}

export async function scoreCentre(db:Pool,day=""){
  const [page,custom]=await Promise.all([footballPage(db),db.query(`SELECT f.id,f.starts_at,f.status,f.source,f.published,
    sports_seconds(f) AS seconds,f.home_score,f.away_score,l.name AS league,l.country,h.name AS home_team,a.name AS away_team,
    coalesce(h.logo_url,CASE WHEN h.logo_data_url IS NOT NULL THEN '/api/football/teams/'||h.id||'/logo' END) home_team_logo,
    coalesce(a.logo_url,CASE WHEN a.logo_data_url IS NOT NULL THEN '/api/football/teams/'||a.id||'/logo' END) away_team_logo,
    (SELECT coalesce(json_agg(json_build_object('kind',e.kind,'team',e.team,'minute',e.minute,'player',e.player) ORDER BY e.id),'[]')
      FROM sports_events e WHERE e.fixture_id=f.id) events
    FROM football_fixtures f JOIN football_leagues l ON l.id=f.league_id
    JOIN football_teams h ON h.id=f.home_team_id JOIN football_teams a ON a.id=f.away_team_id WHERE f.source='custom'`)]);
  const now=Date.now();
  const date=/^\d{4}-\d\d-\d\d$/.test(day)?Date.parse(day):now;
  const rows:Record<string,any>[]=[...page.fixtures.filter(f=>f.source!=="custom"),...custom.rows,...exhibitions(now,Number.isFinite(date)?date:now)];
  for(const r of page.replays){
    const start=new Date(r.start).toISOString();
    const pause=Number(r.pause)||0;
    const elapsed=(now-Date.parse(start))/60000;
    const adjusted=now-60000*Math.max(0,Math.min(pause,elapsed-45));
    const row=simulated("replay-"+r.start+"-"+r.home,r.home,r.away,start,"WinB replay",r.goals,adjusted,90+Number(r.extra||0));
    if(elapsed>=45&&elapsed<45+pause)row.status="HALF_TIME";
    rows.push(row);
  }
  return {now,provider:page.provider.status,feedMessage:page.provider.message,fixtures:rows.map(f=>({
    id:f.source==="provider"&&f.competitionId&&f.provider_id?"feed-"+f.provider_id:f.id,
    source:f.source,published:f.published,league:f.league,country:f.country,starts_at:f.starts_at,status:f.status,
    home_team:f.home_team,away_team:f.away_team,home_team_logo:f.home_team_logo,away_team_logo:f.away_team_logo,
    home_score:f.status==="SCHEDULED"?null:f.home_score,away_score:f.status==="SCHEDULED"?null:f.away_score,
    minute:f.minute??(f.seconds==null?null:Math.floor(f.seconds/60)),events:f.events||[]
  }))};
}
