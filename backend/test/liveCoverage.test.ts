import test from "node:test";
import assert from "node:assert/strict";
import {sportmonksFeed} from "../src/services/sportmonks.js";

test("retain fixture-only live matches and paginate in-play scores",async t=>{
  t.mock.method(globalThis,"fetch",async (url:unknown)=>{
    const path=String(url), live=path.includes("inplay"), more=live&&!path.includes("page=2");
    const id=live?(more?201:202):200;
    return Response.json({data:[{id,league_id:11,league:{name:"Cup"},participants:[
      {id:1,name:"Stars",meta:{location:"home"}},{id:2,name:"Lions",meta:{location:"away"}}],
      starting_at_timestamp:Math.floor(Date.now()/1000)-3600,state_id:22,periods:[{ticking:true,minutes:55}],
      scores:[{description:"CURRENT",score:{participant:"home",goals:1}}]}],pagination:{has_more:more}});
  });
  const feed=await sportmonksFeed("test");
  assert.equal(feed.fixtures.filter(f=>f.status==="LIVE").length,3);
});
