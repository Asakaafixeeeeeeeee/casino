import test from "node:test";
import assert from "node:assert/strict";
import {estimates} from "../src/services/footballEstimates.js";

const game={id:"sm-1",competitionId:"1",starts_at:"2026-12-21",status:"LIVE",
  minute:30,homeId:1,awayId:2,home_score:0,away_score:0};
const history=Array.from({length:12},(_,i)=>({...game,id:String(i),starts_at:"2026-12-01",
  status:"FINISHED",home_score:i%3,away_score:1}));
test("estimates require history and live inputs",()=>{
  assert.deepEqual(estimates(game,[]),[]);
  assert.deepEqual(estimates({...game,minute:null},history),[]);
  assert.deepEqual(estimates({...game,away_score:null},history),[]);
  assert.deepEqual(estimates({...game,status:"FINISHED"},history),[]);
  const prices=estimates({...game,status:"SCHEDULED",minute:null,home_score:null,away_score:null},history);
  assert.ok(new Set(prices.map(p=>p.key)).size>=60);
  assert.equal(prices.filter(p=>p.key==="Correct Score").length,26);
  assert.equal(new Set(prices.map(p=>p.key+"|"+p.name)).size,prices.length);
  assert.ok(prices.every(p=>p.estimate && (p.locked?p.odds===null:p.odds && p.odds>1)));
});
test("score, time and decided markets",()=>{
  const before=estimates(game,history);
  const after=estimates({...game,away_score:1},history);
  assert.ok(after[2]!.odds! < before[2]!.odds!);
  assert.ok(after[0]!.odds! > before[0]!.odds!);
  assert.ok(estimates({...game,minute:75},history)[1]!.odds! < before[1]!.odds!);
  const late=estimates({...game,home_score:2,away_score:1},history);
  assert.ok(late.slice(6,10).every(p=>p.locked));
  assert.ok(late.find(p=>p.key==="Correct Score"&&p.name==="1-1")?.locked);
  assert.ok(!late.some(p=>p.key.startsWith("First half")));
});
