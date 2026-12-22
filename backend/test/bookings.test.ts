import test from "node:test";
import assert from "node:assert/strict";
import {setupWalletDb} from "./helpers/walletDb.js";
import {control} from "../src/services/sportsControl.js";
import {footballPage,saveFootballSettings} from "../src/services/football.js";
import {booking} from "../src/routes/bookings.js";

test("shared booking preserves score picks, rejects stale selections and expires at full time",async()=>{
  const {db}=await setupWalletDb();
  await saveFootballSettings(db,"tester",{enabled:true});
  await control(db,"tester",{action:"wagering",enabled:true});
  const {id}=await control(db,"tester",{action:"create",country:"Ghana",league:"Cup",home:"Stars",away:"Lions",
    start:new Date(Date.now()+3600000).toISOString(),generate:false,correct_pick:"3-2",correct_price:25,extra:10,hs:0,as:0});
  const f:any=(await footballPage(db,{})).fixtures.find((x:any)=>x.id===id);
  const pick={id:f.markets[0].id,odds:Number(f.markets[0].odds)};
  await assert.rejects(booking(db,{picks:[pick,pick]}),/one market/);
  await assert.rejects(booking(db,{picks:[{...pick,odds:1}]}),/changed/);
  const booked=await booking(db,{picks:[pick]});
  assert.match(booked.code,/^[A-Z0-9]{6}$/);
  const loaded=await booking(db,{code:booked.code.toLowerCase()});
  assert.deepEqual(loaded.selections,booked.selections);
  assert.equal(loaded.selections[0]!.match,"Stars v Lions");
  assert.equal((await db.query("SELECT * FROM sports_slips")).rows.length,0);
  await db.query("UPDATE football_fixtures SET status='FINISHED',home_score=3,away_score=2 WHERE id=$1",[id]);
  await assert.rejects(booking(db,{code:booked.code}),/Stars v Lions has ended/);
});
