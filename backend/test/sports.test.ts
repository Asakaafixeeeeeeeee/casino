import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {setupWalletDb} from "./helpers/walletDb.js";
import {control,controls,tickSports} from "../src/services/sportsControl.js";
import {syncFeed} from "../src/services/sportsFeed.js";
import {sportsTickets,placeSports,acknowledge,cashOut} from "../src/services/sportsBets.js";
import {generateMarkets,grade} from "../src/services/sportsMarkets.js";
import {footballPage,saveFootballSettings} from "../src/services/football.js";
import {deposit} from "../src/services/balanceService.js";

test("generated markets are complete and grade from score, half time and events",()=>{
  const lines=generateMarkets(()=>0.5);
  const keys=new Set(lines.map(l=>l.key));
  for(const k of ["1X2","Double Chance","BTTS","Over/Under 2.5","Correct Score","HT/FT","Asian Handicap -0.5","European Handicap 1","Corners 9.5","Cards 3.5","Penalty awarded"])
    assert.ok(keys.has(k),k);
  assert.ok(lines.every(l=>l.odds>1&&l.odds<=500));
  const base={status:"FINISHED",source:"custom",result:null,home_score:2,away_score:1,ht_home:0,ht_away:1};
  assert.equal(grade({...base,market_key:"HT/FT",selection:"2/1"}),"WIN");
  assert.equal(grade({...base,market_key:"Asian Handicap -1",selection:"1"}),"VOID");
  assert.equal(grade({...base,market_key:"Asian Handicap -0.75",selection:"1"}),"HALF_WIN");
  assert.equal(grade({...base,market_key:"Second half result",selection:"1"}),"WIN");
  const ev=[{kind:"GOAL",team:"away",player:"Kofi",minute:10},{kind:"GOAL",team:"home",player:"Ama",minute:50},{kind:"GOAL",team:"home",player:"Ama",minute:80},{kind:"CORNER",team:"home",player:null,minute:3}];
  assert.equal(grade({...base,market_key:"First goal",selection:"2"},ev),"WIN");
  assert.equal(grade({...base,market_key:"Anytime goalscorer",selection:"ama"},ev),"WIN");
  assert.equal(grade({...base,market_key:"First corner",selection:"1"},ev),"WIN");
  assert.equal(grade({...base,status:"POSTPONED",market_key:"1X2",selection:"1"}),"VOID");
});

test("football feed, clock, markets, wallet and trophy",async()=>{
  const {db,userId,client,balance}=await setupWalletDb();
  const admin=(b:Record<string,unknown>)=>control(db,"tester",b);
  await saveFootballSettings(db,"tester",{enabled:true});
  await admin({action:"wagering",enabled:true});
  const start=new Date(Date.now()+3600000).toISOString();
  const {id}=await admin({action:"create",country:"Ghana",league:"Cup",home:"A",away:"B",extra:10,hs:0,as:0,start,logo:"https://example.org/logo.png",
    home_logo:"https://example.org/a.png",generate:false,correct_pick:"3-2",correct_price:25});
  const event={eventId:7,homeTeamName:"C",awayTeamName:"D",tournament:{name:"League",id:5},startTime:start,
    markets:[{name:"1X2",status:1,outcomes:[{name:"1",odds:2,active:1}]}]};
  await syncFeed(db,{data:{events:[event]}},"PENDING");
  const page=async()=> (await footballPage(db,{})).fixtures as Record<string,any>[];
  const first=(await page()).find(f=>f.source==="provider")!;
  assert.equal(first.status,"SCHEDULED");
  await syncFeed(db,{events:[{...event,score:"1:0",matchTime:"15:30"}]},"LIVE");
  const live=(await page()).find(f=>f.id===first.id)!;
  assert.equal(live.seconds,930);assert.equal(live.status,"LIVE");assert.equal(live.home_score,1);
  const mine0=(await page()).find(f=>f.id===id)!;
  assert.equal(mine0.home_score,null);assert.equal(mine0.away_score,null);
  assert.ok(mine0.markets.some((p:any)=>p.key==="Correct Score"&&p.name==="3-2"&&Number(p.odds)===25));
  assert.equal(mine0.logo,"https://example.org/logo.png");assert.equal(mine0.home_team_logo,"https://example.org/a.png");
  const line={action:"line",id,market:"1X2",selection:"1",price:2,visible:true,locked:false};
  await admin(line);
  const find=async()=> (await controls(db)).lines.find(x=>x.fixture_id===id&&x.market_key==="1X2"&&x.selection==="1");
  await admin({...line,locked:true});assert.ok((await find()).effective_lock);
  await admin({...line,price:3,drift:0.01});
  const rule={action:"market",market:"1X2",scope:id,visible:false,locked:false};
  await admin(rule);assert.equal((await find()).effective_visibility,false);
  await admin({...rule,visible:true});
  await client.query("BEGIN");
  await deposit(client,userId,"GHS",100,"sports-test");
  await client.query("COMMIT");
  const input={stake:5,key:randomUUID(),picks:[{id:(await find()).id,odds:3}]};
  await assert.rejects(placeSports(db,userId,{...input,picks:[{...input.picks[0]!,odds:4}]}),/price changed/);
  await admin({action:"limits",id,max_stake:4});
  await assert.rejects(placeSports(db,userId,input),/Maximum stake/);
  await admin({action:"limits",id});
  const bet=await placeSports(db,userId,input);
  await placeSports(db,userId,input);assert.equal(await balance(),95);
  await db.query("UPDATE football_fixtures SET freeze_until=null WHERE id=$1",[first.id]);
  await placeSports(db,userId,{...input,key:randomUUID(),picks:[...input.picks,{id:live.markets[0].id,odds:2}]});
  const open=(await sportsTickets(db,userId)).open;
  assert.equal(open.length,2);
  // kickoff → live, clock running, odds tick
  await db.query("UPDATE football_fixtures SET home_score=3,away_score=2 WHERE id=$1",[id]);
  await admin({action:"kickoff",id});
  await db.query("UPDATE football_markets SET tick_at=now()-interval '18 seconds' WHERE fixture_id=$1",[id]);
  await tickSports(db);
  assert.equal((await page()).find(f=>f.id===id)!.status,"LIVE");
  const kicked=(await page()).find(f=>f.id===id)!;
  assert.deepEqual([kicked.home_score,kicked.away_score],[0,0]);
  assert.equal(Number((await find()).manual),3.01);
  // goal event raises score and freezes markets; undo reverses it
  await admin({action:"event",id,kind:"GOAL",team:"home",player:"Ama"});
  assert.equal((await page()).find(f=>f.id===id)!.home_score,1);assert.ok((await find()).effective_lock);
  await admin({action:"undo",id});assert.equal((await page()).find(f=>f.id===id)!.home_score,0);
  // minute 44 locks, 45+extra1 goes to half time
  await db.query("UPDATE football_fixtures SET clock_at=now()-interval '44 minutes 10 seconds',freeze_until=null WHERE id=$1",[id]);
  assert.ok((await find()).effective_lock);
  await db.query("UPDATE football_fixtures SET clock_at=now()-interval '48 minutes' WHERE id=$1",[id]);
  await tickSports(db);
  assert.equal((await page()).find(f=>f.id===id)!.status,"HALF_TIME");
  await db.query("UPDATE football_fixtures SET ht_until=now() WHERE id=$1",[id]);
  await tickSports(db);
  const second=(await page()).find(f=>f.id===id)!;
  assert.equal(second.status,"LIVE");assert.equal(second.half,2);assert.ok((await find()).effective_lock,"locked until minute 46");
  await db.query("UPDATE football_fixtures SET clock_base=2770 WHERE id=$1",[id]);
  assert.equal((await find()).effective_lock,false);
  // pause holds the clock
  await admin({action:"pause",id});
  const paused=(await page()).find(f=>f.id===id)!.seconds;
  assert.ok(paused>=2770&&paused<2780);assert.ok((await find()).effective_lock);
  await admin({action:"resume",id});
  // cash out offer is live while markets are open
  const offer=(await sportsTickets(db,userId)).open.find(s=>s.id===bet.id)!.cashout;
  assert.ok(offer>0);
  await admin({action:"score",id,hs:2,as:1,extra:10});
  assert.ok((await find()).effective_lock);
  await db.query("UPDATE football_fixtures SET clock_base=0,clock_at=now()-interval '101 minutes',freeze_until=null WHERE id=$1",[id]);
  await tickSports(db);
  assert.equal((await page()).find(f=>f.id===id)!.status,"FINISHED");
  await syncFeed(db,{events:[{...event,status:"FINISHED",score:"1:0"}]},"LIVE");
  await tickSports(db);await tickSports(db);
  assert.equal(await balance(),135);
  const mine=await sportsTickets(db,userId);
  assert.equal(mine.wins.length,2);assert.equal(mine.history.length,0);
  await acknowledge(db,userId,bet.id);
  assert.equal((await sportsTickets(db,userId)).history.length,1);
  // generated match: postpone refunds, delete without bets removes it, copy creates a repeat
  const g=await admin({action:"create",country:"Ghana",league:"Cup",home:"E",away:"F",start});
  const gl=(await controls(db)).lines.filter(l=>l.fixture_id===g.id);
  assert.ok(gl.length>100,"all markets generated");
  const pick=gl.find(l=>l.market_key==="1X2"&&l.selection==="X")!;
  const b2=await placeSports(db,userId,{stake:10,key:randomUUID(),picks:[{id:pick.id,odds:Number(pick.odds)}]});
  await admin({action:"postpone",id:g.id});
  assert.equal(await balance(),135);
  assert.equal((await sportsTickets(db,userId)).history.find(s=>s.id===b2.id)!.status,"VOID");
  const c=await admin({action:"copy",id:g.id,start,repeat:2,every:7});
  assert.ok((await controls(db)).matches.some(m=>m.id===c.id&&m.status==="SCHEDULED"));
  await admin({action:"delete",id:c.id});
  assert.ok(!(await controls(db)).matches.some(m=>m.id===c.id));
  // cash out pays the offer
  const review=(await controls(db)).preview;
  const draft={action:"create",country:"Ghana",league:"Cup",home:"G",away:"H",start};
  await assert.rejects(admin({...draft,review:review.slice(1)}),/full market list/);
  review.find(p=>p.key==="Correct Score"&&p.name==="3-2")!.odds=24.75;
  const h=await admin({...draft,review});
  const saved=(await controls(db)).lines.filter(l=>l.fixture_id===h.id);
  assert.equal(saved.length,review.length);
  for(const p of review)assert.equal(Number(saved.find(l=>l.market_key===p.key&&l.selection===p.name)?.odds),p.odds);
  const hl=(await controls(db)).lines.find(l=>l.fixture_id===h.id&&l.market_key==="1X2"&&l.selection==="1")!;
  const b3=await placeSports(db,userId,{stake:10,key:randomUUID(),picks:[{id:hl.id,odds:Number(hl.odds)}]});
  assert.ok((await controls(db)).exposure.some(e=>e.line===hl.id));
  const value=(await sportsTickets(db,userId)).open.find(s=>s.id===b3.id)!.cashout;
  await cashOut(db,userId,b3.id,value);
  assert.equal(await balance(),125+value);
});
