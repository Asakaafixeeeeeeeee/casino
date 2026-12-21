import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {setupWalletDb} from "./helpers/walletDb.js";
import {control} from "../src/services/sportsControl.js";
import {footballPage,saveFootballSettings} from "../src/services/football.js";
import {sportsTickets,placeSports,cashOut} from "../src/services/sportsBets.js";

test("2-1 ticket: reprice, suspend impossible picks and reject stale offers and late bets",async()=>{
  const {db,userId,balance}=await setupWalletDb();
  await saveFootballSettings(db,"tester",{enabled:true});
  await control(db,"tester",{action:"wagering",enabled:true});
  const {id}=await control(db,"tester",{action:"create",country:"Ghana",league:"Cup",home:"Home",away:"Away",
    start:new Date(Date.now()+3600000).toISOString(),generate:false,correct_pick:"2-1",correct_price:18.54});
  const line=async()=>((await footballPage(db,{})).fixtures as any[]).find(f=>f.id===id).markets.find((m:any)=>m.key==="Correct Score"&&m.name==="2-1");
  const pick=(await line()).id;
  const slip=(await db.query("INSERT INTO sports_slips(user_id,request_id,stake,potential) VALUES($1,$2,400,7416) RETURNING id",[userId,randomUUID()])).rows[0].id;
  await db.query("INSERT INTO sports_legs(slip,line,odds) VALUES($1,$2,18.54)",[slip,pick]);
  const state=async(seconds:number,h:number,a:number)=>{
    await db.query("UPDATE football_fixtures SET status='LIVE',half=2,automatic=true,clock_base=$2,clock_at=now(),home_score=$3,away_score=$4,freeze_until=null WHERE id=$1",[id,seconds,h,a]);
    return (await sportsTickets(db,userId)).open[0].cashout;
  };
  const before=await balance();
  const earlier=await state(4200,1,1);
  const late=await state(5055,2,1);
  assert.ok(earlier>0&&earlier<late&&late>368&&late<7416);
  assert.ok(Number((await line()).odds)<2);
  const stale=()=>placeSports(db,userId,{stake:1,key:randomUUID(),picks:[{id:pick,odds:18.54}]});
  await assert.rejects(stale,/price changed/);
  assert.equal(await state(5100,0,2),null);
  assert.ok((await line()).locked);
  await assert.rejects(cashOut(db,userId,slip,late),/suspended/);
  const last=await state(5310,2,1);
  assert.ok(last>late);
  assert.ok((await line()).locked);
  assert.equal(await state(5340,2,1),null);
  await assert.rejects(cashOut(db,userId,slip,last),/suspended/);
  assert.equal(await balance(),before);
});
