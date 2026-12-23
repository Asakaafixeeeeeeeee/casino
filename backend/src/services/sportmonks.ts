import { estimates } from "./footballEstimates.js";
type Row = Record<string, any>;
type Page = { observed?:number; rows: Row[]; status: number; more: boolean };
const cache = new Map<string, { until: number; result: Promise<Page> }>();

async function request(token: string, path: string): Promise<Page> {
  try {
    const res = await fetch("https://api.sportmonks.com/v3/" + path, {
      headers: { Authorization: token, Accept: "application/json" },
      redirect: "error", signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return { rows: [], status: res.status, more: false };
    const json = await res.json() as Row;
    if (!Array.isArray(json.data)) throw Error();
    return { rows: json.data.filter((r: unknown) => r && typeof r === "object"),
      observed:Date.now(), status: 200, more: json.pagination?.has_more === true };
  } catch {
    return { rows: [], status: 0, more: false };
  }
}

function page(token: string, path: string, ttl: number) {
  const old = cache.get(path);
  if (old && old.until > Date.now()) return old.result;
  for (const [key, item] of cache) if (item.until <= Date.now()) cache.delete(key);
  const entry = { until: Date.now()+ttl, result: request(token,path) };
  cache.set(path,entry);
  void entry.result.then(p => {
    if (p.status !== 200) entry.until = Date.now() + (p.status === 429 ? 300000 : 60000);
  });
  return entry.result;
}

const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
const logo = (v: unknown) => /^https:\/\/cdn\.sportmonks\.com\/[\w./-]+$/.test(text(v)) ? text(v) : null;
export function normalizeMatch(m: Row) {
  const sides: Row[] = Array.isArray(m.participants) ? m.participants : [];
  const home = sides.find(t=>t?.meta?.location==="home");
  const away = sides.find(t=>t?.meta?.location==="away");
  const start = new Date(m.starting_at_timestamp * 1000);
  if (!Number.isSafeInteger(m.id) || !Number.isSafeInteger(m.league_id) ||
      !text(home?.name) || !text(away?.name) || !text(m.league?.name) ||
      !m.starting_at_timestamp || !Number.isFinite(start.getTime())) return null;
  const codes:Record<number,string>={1:"NS",2:"INPLAY_1ST_HALF",3:"HT",4:"BREAK",5:"FT",6:"INPLAY_ET",9:"INPLAY_PENALTIES",21:"EXTRA_TIME_BREAK",22:"INPLAY_2ND_HALF",23:"INPLAY_ET_2ND_HALF",25:"PEN_BREAK"};
  const state = text(m.state?.state)||codes[Number(m.state_id??m.state?.id)]||text(m.state?.short_name);
  const status = state==="NS" ? "SCHEDULED" : ["HT","BREAK","BRK","EXTRA_TIME_BREAK","PEN_BREAK"].includes(state) ? "HALF_TIME" :
    ["INPLAY_1ST_HALF","INPLAY_2ND_HALF","INPLAY_ET","INPLAY_ET_2ND_HALF","INPLAY_PENALTIES","2et","PEN","1st","2nd","ET","PEN_LIVE"].includes(state) ? "LIVE" :
    ["FT","AET","FT_PEN"].includes(state) ? "FINISHED" : null;
  if (!status || (status==="SCHEDULED" && start.getTime()<=Date.now())) return null;
  function goals(side: string) {
    const score = Array.isArray(m.scores) && m.scores.find((s: Row)=>s?.description==="CURRENT" && s.score?.participant===side)?.score?.goals;
    return Number.isInteger(score) ? score : null;
  }
  const period=m.currentPeriod ?? m.current_period ?? (Array.isArray(m.periods)?m.periods.find((p:Row)=>p.ticking):null);
  const minute=status==="HALF_TIME" ? 45 :
    status==="LIVE" && period?.ticking && Number.isInteger(period.minutes) &&
    ["INPLAY_1ST_HALF","INPLAY_2ND_HALF","1st","2nd"].includes(state) ? Number(period.minutes) : null;
  return { id:"sm-"+m.id, provider_id:String(m.id), competitionId:String(m.league_id),
    homeId:Number(home?.id),awayId:Number(away?.id),minute,
    league:text(m.league.name), country:text(m.league.country?.name), source:"provider",
    home_team:text(home?.name), away_team:text(away?.name), home_team_logo:logo(home?.image_path),
    away_team_logo:logo(away?.image_path), starts_at:start.toISOString(), status,
    home_score:goals("home"), away_score:goals("away"), markets:[] };
}

export async function sportmonksFeed(token: string) {
  const day = (n:number)=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
  const include = "?include=participants;league.country;scores;state";
  const range = "football/fixtures/between/"+day(0)+"/"+day(28)+include+"&per_page=50&page=";
  const [live, first] = await Promise.all([
    page(token,"football/livescores/inplay"+include+";periods&per_page=50",15000), page(token,range+1,14000)
  ]);
  const games = new Map<string, NonNullable<ReturnType<typeof normalizeMatch>>>();
  function add(p: Page, inplay: boolean) {
    for (const row of p.rows) {
      const f = normalizeMatch(row);
      if(!f)continue;
      if(inplay && !["LIVE","HALF_TIME","FINISHED"].includes(f.status))continue;
      games.set(f.id,f);
    }
  }
  add(first,false);
  let observed=first.observed||0;
  if (first.more){
    const second=await page(token,range+2,14000);
    add(second,false);
    if(second.observed)observed=Math.min(observed,second.observed);
  }
  const base="football/livescores";
  const path=base+"/inplay"+include+";periods&per_page=50";
  let scores=live;
  let activePath=path;
  if(live.status!==200&&![401,429].includes(live.status)){
    activePath=base+"/inplay"+include;
    scores=await page(token,activePath,15000);
  }
  add(scores,true);
  const hasLive=()=>[...games.values()].some(f=>["LIVE","HALF_TIME"].includes(f.status));
  if(!hasLive()&&![401,429].includes(scores.status)){
    const all=await page(token,base+include+"&per_page=50",20000);
    if(all.status===200){activePath=base+include+"&per_page=50";scores=all;add(all,true);}
  }
  for(let i=2,more=scores.more;more&&i<=10;i++){
    const next=await page(token,activePath+"&page="+i,15000);
    add(next,true);more=next.more;
  }
  // Separate weekly windows keep history bounded. Never wait on a cold
  // history download to deliver the live scoreboard.
  const history:NonNullable<ReturnType<typeof normalizeMatch>>[]=[];
  if (games.size) {
    const windows=Array.from({length:6},(_,i)=>
      "football/fixtures/between/"+day(-7*(i+1))+"/"+day(-7*i-1)+include+"&per_page=50");
    const results=Promise.all(windows.map(path=>page(token,path,21600000)));
    let timer:ReturnType<typeof setTimeout>|undefined;
    const weeks=await Promise.race([results,new Promise<Page[]>(resolve=>{
      timer=setTimeout(()=>resolve([]),350);
    })]);
    clearTimeout(timer);
    for(const week of weeks) for(const row of week.rows) {
      if(row.state?.state!=="FT" && row.state?.short_name!=="FT") continue;
      const match=normalizeMatch(row);
      if(match) history.push(match);
    }
  }
  const ok = first.status===200 || scores.status===200;
  const fixtures=[...games.values()].map(f=>({...f,markets:estimates(f,history)}));
  return { fixtures, history, observed:new Date(observed), status:ok?"connected":"unavailable",
    message:scores.status!==200?"Live feed unavailable ("+(scores.status||"timeout")+"). Showing available fixtures.":
      !hasLive()?"Sportmonks currently reports no live matches in the available coverage.":
      first.status!==200?"Upcoming fixtures are temporarily unavailable.":null,
    fixturesHttp:first.status, liveHttp:scores.status };
}

// Admin diagnostics only. Return observed coverage, never provider bodies or headers.
export async function sportmonksCoverage(token: string) {
  const [feed, leagues, pre, live] = await Promise.all([
    sportmonksFeed(token),
    page(token,"my/leagues",3600000),
    page(token,"football/odds/pre-match?include=market",900000),
    page(token,"football/odds/inplay?include=market",900000)
  ] as const);
  const markets = (p:Page)=>({http:p.status,more:p.more,
    observed:[...new Set(p.rows.map(r=>text(r.market?.name)).filter(Boolean))]});
  return { fixtures:feed.fixturesHttp, liveScores:feed.liveHttp,
    leagues:{http:leagues.status,more:leagues.more,names:leagues.rows.map(r=>text(r.name)).filter(Boolean)},
    preMatch:markets(pre),inPlay:markets(live) };
}
