import test from "node:test";
import assert from "node:assert/strict";
import {scoreCentre} from "../src/services/scoreCentre.js";
import {setupWalletDb} from "./helpers/walletDb.js";
import {control} from "../src/services/sportsControl.js";

test("admin score feed also includes custom games once",async()=>{
  const {db}=await setupWalletDb();
  const {id}=await control(db,"tester",{action:"create",country:"Ghana",league:"Cup",home:"Stars",away:"Lions",
    start:new Date(Date.now()+3600000).toISOString(),generate:false,correct_pick:"3-2",correct_price:25,extra:10,hs:0,as:0});
  await db.query("UPDATE football_fixtures SET published=true WHERE id=$1",[id]);
  assert.ok((await scoreCentre(db,true)).fixtures.some(f=>f.id===id));
  await db.query("UPDATE football_fixtures SET published=false WHERE id=$1",[id]);
  const guest=await scoreCentre(db,true);
  assert.ok(!guest.fixtures.some(f=>f.id===id||f.id==="practice-2"));
  assert.ok(!guest.fixtures.some(f=>"markets" in f||"updated_by" in f));
  const board=await scoreCentre(db);
  assert.equal(board.fixtures.filter(f=>f.id===id).length,1);
  assert.ok(!board.fixtures.some(f=>String(f.id).startsWith("practice-")));
});
