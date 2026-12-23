import test from "node:test";
import assert from "node:assert/strict";
import {exhibitions,publicExhibitions,scoreCentre} from "../src/services/scoreCentre.js";
import {clubCrest} from "../src/services/clubCrests.js";
import {setupWalletDb} from "./helpers/walletDb.js";
import {control} from "../src/services/sportsControl.js";

test("200 score-only fixtures, all timed in GMT and 400 distinct crests",()=>{
  const first=Date.parse("2026-12-23T14:00Z");
  const rows=publicExhibitions(first-1);
  assert.equal(rows.length,200);
  assert.equal(new Set(rows.flatMap(f=>[f.home_team,f.away_team])).size,400);
  assert.equal(new Set(Array.from({length:400},(_,i)=>clubCrest(i+1))).size,400);
  assert.equal(clubCrest(401),"");
  assert.ok(rows.every(f=>f.status==="SCHEDULED"&&!f.events.length&&!f.markets.length&&f.home_score===null));
  assert.equal(exhibitions(first)[0]!.status,"LIVE");
  assert.equal(exhibitions(first+5400000)[0]!.status,"FINISHED");
  const end=exhibitions(Date.parse("2026-12-23T19:30Z"));
  assert.ok(end.every(f=>f.status==="FINISHED" && Number(f.home_score)+Number(f.away_score)===f.events.length));
  assert.equal(publicExhibitions(Date.parse("2026-12-24T00:00Z")).length,0);
});
test("admin score feed also includes custom games once",async()=>{
  const {db}=await setupWalletDb();
  const {id}=await control(db,"tester",{action:"create",country:"Ghana",league:"Cup",home:"Stars",away:"Lions",
    start:new Date(Date.now()+3600000).toISOString(),generate:false,correct_pick:"3-2",correct_price:25,extra:10,hs:0,as:0});
  const board=await scoreCentre(db);
  assert.equal(board.fixtures.filter(f=>f.id===id).length,1);
  assert.equal(board.fixtures.filter(f=>f.source==="simulation").length,200);
});
