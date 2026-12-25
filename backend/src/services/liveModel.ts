import {grade} from "./sportsMarkets.js";

type Fixture = {status:string;source:string;seconds:number;extra:number;home_score:number|null;away_score:number|null};
type Line = {key:string;name:string;odds:number|string;locked:boolean};
export const supported=/^(1X2|Double Chance|Draw No Bet|BTTS|Correct Score|Odd\/Even|Clean sheet|Winning margin|(?:Over\/Under|Home goals|Away goals|Total goals|Asian Handicap|European Handicap) -?\d+(?:\.\d+)?)$/;

function goals(mean:number){
  const values=[Math.exp(-mean)];
  for(let n=1;n<=10;n++)values.push(values[n-1]!*mean/n);
  return values;
}

// An estimate for custom games only. Work in 30-second windows so a price
// can be reviewed and accepted. Never use a scripted or future result.
export function liveModel(f:Fixture){
  const elapsed=Number(f.seconds);
  const h=f.home_score,a=f.away_score;
  const active=f.status==="LIVE";
  const custom=active&&f.source==="custom";
  const remaining=(90+Number(f.extra||0)-Math.floor(elapsed/30)/2)/90;
  // Neutral full-match scoring assumptions for custom games without a live feed.
  const home=goals(1.45*remaining),away=goals(1.2*remaining);
  return (m:Line,cashout=false)=>{
    const closed={odds:Number(m.odds),locked:true};
    if(m.locked || (active&&(!Number.isFinite(elapsed)||elapsed<0||elapsed>=(cashout?89:88)*60)))return closed;
    if(!active)return {odds:Number(m.odds),locked:false};
    if(h==null||a==null)return closed;
    if(m.key==="First goal"&&h+a>0)return closed;
    if(m.key==="Correct Score"){
      const target=/^(\d+)[:-](\d+)$/.exec(m.name);
      if(target&&(Number(target[1])<h||Number(target[2])<a))return closed;
      if(m.name==="Other"&&(h>4||a>4))return closed;
    }
    if(!custom)return {odds:Number(m.odds),locked:false};
    // Suspend markets that need separate event or half-specific data late in play.
    if(!supported.test(m.key))return elapsed>=4800?closed:{odds:Number(m.odds),locked:false};
    let win=0,loss=0;
    for(const [i,x] of home.entries())for(const [j,y] of away.entries()){
      const p=x*y;
      const result=grade({market_key:m.key,selection:m.name,result:null,status:"FINISHED",
        source:"custom",home_score:h+i,away_score:a+j,ht_home:null,ht_away:null});
      if(!result)return closed;
      if(result==="WIN")win+=p;
      if(result==="LOSS")loss+=p;
      if(result==="HALF_WIN")win+=p/2;
      if(result==="HALF_LOSS")loss+=p/2;
    }
    if(!(win>0&&loss>0))return closed;
    const fair=(win+loss)/win;
    // Apply the trading margin only to new prices. Cashout already has an 8% deduction.
    if(cashout)return {odds:fair,locked:false};
    const odds=Math.round(100*fair/1.06)/100;
    if(odds<1.01||odds>999)return closed;
    return {odds,locked:false};
  };
}
