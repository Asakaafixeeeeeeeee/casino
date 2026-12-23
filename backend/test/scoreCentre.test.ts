import test from "node:test";
import assert from "node:assert/strict";
import {exhibitions,publicExhibitions,scoreCentre} from "../src/services/scoreCentre.js";
import {clubCrest} from "../src/services/clubCrests.js";
import {setupWalletDb} from "./helpers/walletDb.js";
import {control} from "../src/services/sportsControl.js";

test("200 practice fixtures, all timed in GMT and 400 distinct crests",()=>{
  const rows=publicExhibitions(Date.parse("2026-12-23T00:00Z"));
  const first=Date.parse(rows[0]!.starts_at);
  for(let day=0;day<3;day++){
    const list=publicExhibitions(Date.UTC(2026,11,23+day));
    assert.equal(list[0]!.id,'exhibition-'+day+'-'+(day+1));
    assert.deepEqual([14,15,16,17,18].map(h=>list.filter(f=>new Date(f.starts_at).getUTCHours()===h).length),[15,55,65,60,5]);
    assert.equal(new Set(list.map(f=>f.id)).size,200);
  }
  assert.equal(rows.length,200);
  assert.equal(new Set(rows.flatMap(f=>[f.home_team,f.away_team])).size,400);
  assert.equal(new Set(Array.from({length:400},(_,i)=>clubCrest(i+1))).size,400);
  assert.equal(clubCrest(401),"");
  assert.ok(rows.every(f=>f.status==="SCHEDULED"&&!f.events.length&&!f.markets.length&&f.home_score===null));
  assert.equal(exhibitions(first)[0]!.status,"LIVE");
  assert.equal(exhibitions(first+5400000)[0]!.status,"FINISHED");
  const end=exhibitions(Date.parse("2026-12-23T20:30Z"));
  assert.ok(end.every(f=>f.status==="FINISHED" && Number(f.home_score)+Number(f.away_score)===f.events.length));

});
test("admin score feed also includes custom games once",async()=>{
  const {db}=await setupWalletDb();
  const {id}=await control(db,"tester",{action:"create",country:"Ghana",league:"Cup",home:"Stars",away:"Lions",
    start:new Date(Date.now()+3600000).toISOString(),generate:false,correct_pick:"3-2",correct_price:25,extra:10,hs:0,as:0});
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
