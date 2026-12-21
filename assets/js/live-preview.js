// Display-only simulation. No provider fixtures, tickets or settlement inputs.
function simulateFootball(f,elapsed){
  const cycle=elapsed%360;
  const events=[[20,1],[55,0],[105,1],[170,0],[230,0],[295,1]];
  let h=f.initial[0],a=f.initial[1],hi=Math.max(0,h-a),lo=Math.max(0,a-h),last=-100;
  for(const [t,side] of events){
    if(cycle<t)break;
    if(side)a++;else h++;
    hi=Math.max(hi,h-a);lo=Math.max(lo,a-h);last=t;
  }
  f.seconds=f.minute*60+cycle;
  f.home_score=h;f.away_score=a;
  f.paused=cycle-last<4;
  const remaining=(5400-f.seconds)/5400;
  const rate=2.8*remaining,share=f.share;
  const poisson=mu=>{
    const out=[Math.exp(-mu)];
    for(let i=1;i<=14;i++)out.push(out[i-1]*mu/i);
    return out;
  };
  const home=poisson(rate*share),away=poisson(rate*(1-share));
  const prob=test=>{
    let p=0;
    home.forEach((v,i)=>away.forEach((w,j)=>{if(test(h+i,a+j))p+=v*w;}));
    return p;
  };
  const markets=[];
  function add(key,names,ps,cat="Main"){
    ps.forEach((p,i)=>markets.push({name:names[i],key,cat,locked:f.paused||p==null||p<=0||p>=1-1e-9,
      odds:p?Math.min(999,Math.max(1.01,.95/p)):0}));
  }
  const trio=["Home","Draw","Away"];
  const result=d=>[prob((x,y)=>x+d>y),prob((x,y)=>x+d===y),prob((x,y)=>x+d<y)];
  const [w,d,l]=result(0);
  add("1X2",trio,[w,d,l]);
  // Probability of ever reaching a lead before full time, conditional on remaining goal count.
  const counts=poisson(rate);
  function reach(target,sign){
    if((sign===1?hi:lo)>=target)return null;
    let states=new Map([[sign*(h-a),1]]),hit=0,p=0;
    const chance=sign===1?share:1-share;
    for(let i=1;i<counts.length;i++){
      const next=new Map();
      for(const [score,mass] of states){
        if(score+1>=target)hit+=mass*chance;
        else next.set(score+1,(next.get(score+1)||0)+mass*chance);
        next.set(score-1,(next.get(score-1)||0)+mass*(1-chance));
      }
      states=next;p+=hit*counts[i];
    }
    return p;
  }
  for(const n of [1,2])add("1X2 · "+n+"UP",trio,[reach(n,1),d,reach(n,-1)]);
  const binary=(key,p,cat,names=["Yes","No"])=>add(key,names,[p,p==null?null:1-p],cat);
  for(let i=0;i<=Math.max(h+a+3,5);i++){
    const line=i+.5;
    binary("Over/Under "+line,i<h+a?null:prob((x,y)=>x+y>line),"Goals",["Over","Under"]);
  }
  add("Double Chance",["1X","12","X2"],[w+d,w+l,d+l]);
  binary("BTTS",h&&a?null:prob((x,y)=>x>0&&y>0),"Goals");
  const none=Math.exp(-rate);
  add("Next Goal · "+(h+a+1),["Home","None","Away"],[(1-none)*share,none,(1-none)*(1-share)],"Goals");
  for(const n of [-2,-1,1,2])add("Handicap "+(n>0?n+":0":"0:"+(-n)),trio,result(n),"Handicap");
  for(const n of [-1.5,-.5,.5,1.5])binary("Asian Handicap "+(n>0?"+":"")+n,prob((x,y)=>x+n>y),"Handicap",["Home","Away"]);
  for(const n of [1,2,3]){
    binary("Home to lead by "+n,reach(n,1),"Goals");
    binary("Away to lead by "+n,reach(n,-1),"Goals");
  }
  const scores=[],ps=[];
  for(let x=0;x<=4;x++)for(let y=0;y<=4;y++){
    scores.push(x+":"+y);ps.push((home[x-h]||0)*(away[y-a]||0));
  }
  add("Correct Score",scores,ps,"Score");
  f.other=prob((x,y)=>x>4||y>4);
  f.markets=markets;
}
