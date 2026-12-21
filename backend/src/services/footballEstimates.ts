export type MatchData = {
  id: string; competitionId: string; status: string; starts_at: string;
  homeId: number; awayId: number; home_score: number|null; away_score: number|null;
  minute: number|null;
};

// Independent Poisson goals, conditional on the current score. Shrink small
// samples towards the observed league average with five games of prior weight.
export function estimates(f: MatchData, history: MatchData[]) {
  const scheduled = f.status === "SCHEDULED";
  if (!scheduled && !["LIVE","HALF_TIME"].includes(f.status)) return [];
  const minute = scheduled ? 0 : f.minute;
  const h = scheduled ? 0 : f.home_score, a = scheduled ? 0 : f.away_score;
  if (minute == null || minute < 0 || minute >= 90 || h == null || a == null || h < 0 || a < 0) return [];
  const games = history.filter(g=>g.status==="FINISHED" && g.competitionId===f.competitionId &&
    g.starts_at<f.starts_at && g.home_score!=null && g.away_score!=null);
  if (games.length < 10) return [];
  const avg = (key:"home_score"|"away_score")=>games.reduce((sum,g)=>sum+g[key]!,0)/games.length;
  const home = avg("home_score"), away = avg("away_score"), base = (home+away)/2;
  if (!home || !away) return [];
  function strength(id:number) {
    let scored=0, allowed=0, count=0;
    for (const g of games) {
      if (id!==g.homeId && id!==g.awayId) continue;
      count++;
      scored += id===g.homeId ? g.home_score! : g.away_score!;
      allowed += id===g.homeId ? g.away_score! : g.home_score!;
    }
    if (count<3) return null;
    const relative=(n:number)=>(n+5*base)/((count+5)*base);
    return {attack:relative(scored), defense:relative(allowed)};
  }
  const x=strength(f.homeId), y=strength(f.awayId);
  if (!x || !y) return [];
  function goals(rate:number) {
    const mean=rate*(90-minute!)/90;
    const p=[Math.exp(-mean)];
    for(let i=1;i<=24;i++) p.push(p[i-1]!*mean/i);
    return p;
  }
  const left=goals(home*x.attack*y.defense), right=goals(away*y.attack*x.defense);
  let win=0, draw=0, loss=0, over=0, both=0;
  left.forEach((p,i)=>right.forEach((q,j)=>{
    const u=h+i, v=a+j, weight=p*q;
    if (u>v) win+=weight;
    else if (u===v) draw+=weight;
    else loss+=weight;
    if (u+v>2) over+=weight;
    if (u && v) both+=weight;
  }));
  function market(key:string, outcomes:Record<string,number>) {
    return Object.entries(outcomes).map(([name,p])=>{
      const locked=p<0.001 || p>0.995;
      return {id:f.id+"-"+key+"-"+name, key,name,locked,estimate:true,
        odds:locked?null:Number((1/p).toFixed(2))};
    });
  }
  return [
    ...market("1X2",{Home:win,Draw:draw,Away:loss}),
    ...market("Double Chance",{"1X":win+draw,"12":win+loss,"X2":draw+loss}),
    ...market("Over/Under 2.5",{Over:over,Under:1-over}),
    ...market("BTTS",{Yes:both,No:1-both})
  ];
}
