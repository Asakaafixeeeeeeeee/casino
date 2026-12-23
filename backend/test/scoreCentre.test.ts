import test from "node:test";
import assert from "node:assert/strict";
import {editPractice,practiceList,exhibitions,publicExhibitions,scoreCentre} from "../src/services/scoreCentre.js";
import {clubCrest} from "../src/services/clubCrests.js";
import {setupWalletDb} from "./helpers/walletDb.js";
import {control} from "../src/services/sportsControl.js";

test("200 practice fixtures, all timed in GMT and 400 distinct crests",()=>{
  const rows=publicExhibitions(Date.parse("2026-12-23T00:00Z"));
  const first=Date.parse(rows[0]!.starts_at);
  rows.forEach((f,i)=>assert.equal(Date.parse(f.starts_at.slice(0,10)),Date.UTC(2026,11,23+i)));
  assert.deepEqual([14,15,16,17,18].map(h=>rows.filter(f=>new Date(f.starts_at).getUTCHours()===h).length),[15,55,65,60,5]);
  assert.deepEqual(exhibitions(first+86400000).map(f=>f.starts_at),rows.map(f=>f.starts_at));
  assert.equal(rows.length,200);
  assert.equal(new Set(rows.flatMap(f=>[f.home_team,f.away_team])).size,400);
  assert.equal(new Set(Array.from({length:400},(_,i)=>clubCrest(i+1))).size,400);
  assert.equal(clubCrest(401),"");
  assert.ok(rows.every(f=>f.status==="SCHEDULED"&&!f.events.length&&!f.markets.length&&f.home_score===null));
  assert.equal(exhibitions(first)[0]!.status,"LIVE");
  assert.equal(exhibitions(first+5400000)[0]!.status,"FINISHED");
  const end=exhibitions(Date.parse(rows[199]!.starts_at)+5400000);
  assert.ok(end.every(f=>f.status==="FINISHED" && Number(f.home_score)+Number(f.away_score)===f.events.length));

});
test("admin score feed also includes custom games once",async()=>{
  const {db}=await setupWalletDb();
  const {id}=await control(db,"tester",{action:"create",country:"Ghana",league:"Cup",home:"Stars",away:"Lions",
    start:new Date(Date.now()+3600000).toISOString(),generate:false,correct_pick:"3-2",correct_price:25,extra:10,hs:0,as:0});
  const edit={n:2,home:"East",away:"West",league:"Cup",starts_at:"2026-12-23T18:35:00Z",published:false};
  await editPractice(db,"tester",edit);
  assert.equal((await practiceList(db)).length,199);
  await db.query("UPDATE football_fixtures SET published=true WHERE id=$1",[id]);
  assert.ok((await scoreCentre(db,true)).fixtures.some(f=>f.id===id));
  await db.query("UPDATE football_fixtures SET published=false WHERE id=$1",[id]);
  const guest=await scoreCentre(db,true);
  assert.equal(guest.fixtures.filter(f=>f.source==="simulation").length,199);
  assert.ok(!guest.fixtures.some(f=>f.id===id||f.id==="practice-2"));
  assert.ok(!guest.fixtures.some(f=>"markets" in f||"updated_by" in f));
  assert.equal((await practiceList(db,true))[1]!.home_team,"East");
  await editPractice(db,"tester",{...edit,published:true});
  assert.equal((await practiceList(db))[1]!.starts_at,"2026-12-23T18:35:00.000Z");
  await editPractice(db,"tester",{n:2,reset:true});
  assert.equal((await practiceList(db))[1]!.starts_at.slice(0,10),"2026-12-24");
  const board=await scoreCentre(db);
  assert.equal(board.fixtures.filter(f=>f.id===id).length,1);
  assert.equal(board.fixtures.filter(f=>f.source==="simulation").length,200);
});

test("all clubs have distinct silhouettes and illustrations",()=>{
  const logos=Array.from({length:400},(_,i)=>clubCrest(i+1));
  for(const pattern of [/<clipPath id="field"><path d="([^"]+)"/,/paint-order="stroke" d="([^"]+)"/]){
    const paths=logos.map(svg=>svg.match(pattern)?.[1]);
    assert.ok(paths.every(Boolean));
    assert.equal(new Set(paths).size,400);
  }
});

test("virtual live score overrides, clock and final result",async()=>{
  const {db}=await setupWalletDb();
  const act=async(action:string)=>(await editPractice(db,"admin",{n:10,action}))[9]!;
  await editPractice(db,"admin",{n:10,home:"East",away:"West",league:"Cup",published:true,starts_at:new Date(Date.now()-30000).toISOString()});
  const start=await act("pause");
  assert.equal(start.running,false);
  const home=await act("home");
  assert.equal(home.home_score,Number(start.home_score)+1);
  assert.equal(home.seconds,start.seconds);
  const guest=await act("away");
  assert.equal(guest.away_score,Number(start.away_score)+1);
  assert.equal((await act("undo-home")).home_score,start.home_score);
  assert.equal((await act("automatic")).manual,false);
  assert.equal((await act("resume")).running,true);
  const final=await act("finish");
  assert.equal(final.status,"FINISHED");
  await assert.rejects(act("home"));
  assert.equal((await practiceList(db))[9]!.status,"FINISHED");
});
