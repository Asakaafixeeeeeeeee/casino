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
  function goals(rate:number, duration=90-minute!) {
    const mean=rate*duration/90;
    const p=[Math.exp(-mean)];
    for(let i=1;i<=24;i++) p.push(p[i-1]!*mean/i);
    return p;
  }
  const homeRate=home*x.attack*y.defense, awayRate=away*y.attack*x.defense;
  const left=goals(homeRate), right=goals(awayRate);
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
      return {key,name,locked,estimate:true,
        odds:locked?null:Number((1/p).toFixed(2))};
    });
  }
  const lines=[
    ...market("1X2",{Home:win,Draw:draw,Away:loss}),
    ...market("Double Chance",{"1X":win+draw,"12":win+loss,"X2":draw+loss}),
    ...market("Over/Under 2.5",{Over:over,Under:1-over}),
    ...market("BTTS",{Yes:both,No:1-both})
  ];
  // Price mutually exclusive outcomes from the same remaining-goal distribution.
  function distribution(l:number[],r:number[],startH:number,startA:number) {
    const cells:{u:number;v:number;p:number}[]=[];
    l.forEach((p,i)=>r.forEach((q,j)=>{
      if(p*q>1e-12)cells.push({u:startH+i,v:startA+j,p:p*q});
    }));
    return (test:(u:number,v:number)=>boolean)=>cells.reduce((s,c)=>test(c.u,c.v)?s+c.p:s,0);
  }
  const prob=distribution(left,right,h,a);
  const yesNo=(key:string,p:number)=>lines.push(...market(key,{Yes:p,No:1-p}));
  const totals=(key:string,p:number)=>lines.push(...market(key,{Over:p,Under:1-p}));
  const conditional=(p:number,q:number)=>p+q>1e-9?p/(p+q):0;
  lines.push(...market("Draw No Bet",{Home:conditional(win,loss),Away:conditional(loss,win)}));
  for(const n of [0.5,1.5,2.5,3.5,4.5,5.5,6.5]){
    if(n!==2.5)totals("Over/Under "+n,prob((u,v)=>u+v>n));
    if(n<=4.5){
      totals("Home goals "+n,prob(u=>u>n));
      totals("Away goals "+n,prob((_,v)=>v>n));
    }
  }
  const exact:Record<string,number>={};
  for(let i=0;i<=4;i++)for(let j=0;j<=4;j++)exact[i+"-"+j]=prob((u,v)=>u===i&&v===j);
  exact.Other=prob((u,v)=>u>4||v>4);
  lines.push(...market("Correct Score",exact));
  for(let n=-3;n<=3;n+=0.5){
    const one=prob((u,v)=>u+n>v),two=prob((u,v)=>u+n<v);
    const sign=n>0?"+"+n:String(n);
    lines.push(...market("Asian Handicap "+sign,{Home:conditional(one,two),Away:conditional(two,one)}));
    if(n && Number.isInteger(n))lines.push(...market("European Handicap "+sign,{Home:one,Draw:1-one-two,Away:two}));
  }
  const odd=prob((u,v)=>(u+v)%2===1);
  lines.push(...market("Odd/Even",{Odd:odd,Even:1-odd}));
  for(const side of ["Home","Away"]){
    const homeSide=side==="Home";
    yesNo(side+" clean sheet",prob((u,v)=>(homeSide?v:u)===0));
    yesNo(side+" win to nil",prob((u,v)=>homeSide?u>0&&v===0:v>0&&u===0));
    const teamOdd=prob((u,v)=>(homeSide?u:v)%2===1);
    lines.push(...market(side+" goals odd/even",{Odd:teamOdd,Even:1-teamOdd}));
  }
  const none=left[0]!*right[0]!;
  lines.push(...market(h+a?"Next goal":"First goal",{Home:(1-none)*homeRate/(homeRate+awayRate),None:none,Away:(1-none)*awayRate/(homeRate+awayRate)}));
  const margin:Record<string,number>={Draw:draw};
  for(const n of [1,2,3]){
    const label=n===3?"3+":n;
    margin["Home "+label]=prob((u,v)=>n===3?u-v>=3:u-v===n);
    margin["Away "+label]=prob((u,v)=>n===3?v-u>=3:v-u===n);
  }
  lines.push(...market("Winning margin",margin));
  // A half already underway cannot be reconstructed from the aggregate score.
  if(scheduled || f.status==="HALF_TIME"){
    for(const half of scheduled?["First half","Second half"]:["Second half"]){
      const part=distribution(goals(homeRate,45),goals(awayRate,45),0,0);
      const p=part((u,v)=>u>v),q=part((u,v)=>u<v);
      lines.push(...market(half+" result",{Home:p,Draw:1-p-q,Away:q}));
      for(const n of [0.5,1.5,2.5,3.5])totals(half+" goals "+n,part((u,v)=>u+v>n));
      yesNo(half+" BTTS",part((u,v)=>u>0&&v>0));
      lines.push(...market(half+" double chance",{"1X":1-q,"12":p+q,"X2":1-p}));
    }
  }
  return lines;
}
