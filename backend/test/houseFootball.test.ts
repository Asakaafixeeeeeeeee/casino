import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {setupWalletDb} from "./helpers/walletDb.js";
import {publishHouse,recordResult} from "../src/services/houseFootball.js";
import {placeSports,settleSports} from "../src/services/sportsBets.js";
import {booking} from "../src/routes/bookings.js";
import {deposit} from "../src/services/balanceService.js";
import {normalizeMatch} from "../src/services/sportmonks.js";
import {footballPage} from "../src/services/football.js";
import {grade} from "../src/services/sportsMarkets.js";

test("score-based house markets grade from the regulation result",()=>{
  // The line is applied to the home score, as in footballEstimates.
  for(const [market_key,selection] of [["Asian Handicap -1.5","Away"],["Asian Handicap +1.5","Home"],["European Handicap +1","Home"],
    ["Home clean sheet","No"],["Away win to nil","No"],["Home goals odd/even","Even"],
    ["Winning margin","Home 1"],["Correct Score","2-1"],["Over/Under 2.5","Over"]] as const){
    assert.equal(grade({market_key,selection,home_score:2,away_score:1,ht_home:null,ht_away:null,
      status:"FINISHED",source:"provider",result:null}),"WIN",market_key);
  }
});

test("house odds use stable selections, expire, close at kickoff and settle once",async()=>{
  const {db,userId,client,balance}=await setupWalletDb();
  await db.query("UPDATE football_settings SET enabled=true,wagering_enabled=true");
  const participants=[{id:1,name:"Stars",meta:{location:"home"}},{id:2,name:"Lions",meta:{location:"away"}}];
  const f=normalizeMatch({participants,id:55,league_id:5,league:{name:"Cup"},state:{state:"NS"},
    starting_at_timestamp:Math.floor(Date.now()/1000)+3600})!;
  const game={...f,markets:["Over/Under 2.5","First goal"].map(key=>({key,odds:2,locked:false,estimate:true,name:"Over"}))};
  await publishHouse(db,[game],new Date(Date.now()-60000));
  const prices=async()=>(await db.query("SELECT * FROM sports_prices")).rows;
  const [p]=await prices();
  assert.equal(p.locked,true);
  await publishHouse(db,[game],new Date());
  assert.equal((await prices()).length,1);
  assert.equal((await prices())[0].id,p.id);
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>Response.json({data:[{participants,id:55,league_id:5,league:{name:"Cup"},
      state:{state:"NS"},starting_at_timestamp:Date.parse(f.starts_at)/1000}]});
    const board=await footballPage(db,{SPORTMONKS_API_TOKEN:"mock"});
    const games=board.fixtures as Record<string,any>[];
    assert.equal(games.length,1);
    assert.equal(games[0]!.markets[0].id,p.id);
    assert.equal(games[0]!.markets[0].locked,false);
  }finally{globalThis.fetch=original;}
  await client.query("BEGIN");
  await deposit(client,userId,"GHS",100,"test-house");
  await client.query("COMMIT");
  const input={stake:5,key:randomUUID(),picks:[{id:p.id,odds:2}]};
  const ticket=await booking(db,input);
  assert.equal((await booking(db,{code:ticket.code})).selections[0]!.key,"Over/Under 2.5");
  await placeSports(db,userId,input);
  assert.equal(await balance(),95);
  await db.query("UPDATE football_fixtures SET starts_at=now()-interval '2 hours'");
  await assert.rejects(placeSports(db,userId,{...input,key:randomUUID()}),/Market closed/);
  const row={id:55,participants,state:{state:"FT"},scores:participants.map(p=>({participant_id:p.id,
    description:"CURRENT",score:{goals:p.id,participant:p.meta.location}}))};
  await recordResult(db,{...row,scores:[]});
  await recordResult(db,{...row,state:{state:"HT"}});
  await settleSports(db);
  assert.equal(await balance(),95);
  await recordResult(db,row);
  await settleSports(db);
  await settleSports(db);
  assert.equal(await balance(),105);
  await assert.rejects(booking(db,{code:ticket.code}),/has ended/);
});
