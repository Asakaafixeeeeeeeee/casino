import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {once} from "node:events";
import type {Pool} from "pg";
import {balancesRouter} from "../src/routes/balances.js";

test("MoMo name mismatches allow immediate retries and only a match gets proof",async t=>{
  const env={...process.env};
  Object.assign(process.env,{MOOLRE_PAYOUTS_ENABLED:"true",MOOLRE_USER:"test",MOOLRE_ACCOUNT:"test",
    MOOLRE_KEY:"test",ACCOUNTS_INTERNAL_SECRET:"test-internal-secret"});
  t.after(()=>{process.env=env;});
  const request=globalThis.fetch;
  t.mock.method(globalThis,"fetch",async (url:string)=>{
    assert.equal(new URL(url).hostname,"moolre.test");
    return Response.json({status:1,data:"Ama Mensah"});
  });
  const app=express();
  app.use(express.json(),(req,_res,next)=>{
    Object.assign(req,{user:{id:"tester",accountId:"test",phone:"0241000001"}});
    next();
  },balancesRouter({} as Pool));
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>{server.close();});
  await once(server,"listening");
  const address=server.address();
  assert.ok(address&&typeof address!=="string");
  const check=(full_name:string)=>request("http://127.0.0.1:"+address.port+"/withdraw/verify-name",{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({full_name})
  });
  for(let n=0;n<10;n++){
    const result=await check("Wrong Name");
    assert.equal(result.status,409);
    assert.equal((await result.json() as {proof?:string}).proof,undefined);
  }
  const result=await check("Ama Mensah");
  assert.equal(result.status,200);
  assert.ok((await result.json() as {proof:string}).proof);
});
