import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {setupWalletDb} from "./helpers/walletDb.js";
import {sendNotice,claimNotice,playerControls,setActionLock,blockedReason} from "../src/services/playerControls.js";
import {assertStakeAllowed} from "../src/games/availability.js";

test("notices are scoped and claimed once, financial locks are independent and auditable",async()=>{
  const {db,userId}=await setupWalletDb();
  const other=(await db.query(`INSERT INTO users(email,password_hash,country_code,primary_currency_code)
    VALUES('player2@example.test','x','GH','GHS') RETURNING id`)).rows[0].id;
  const input={id:randomUUID(),target:userId,destination:"history",message:"Please contact support."};
  await assert.rejects(sendNotice(db,"admin",{...input,destination:"https://example.org"}));
  assert.equal((await sendNotice(db,"admin",input)).count,1);
  assert.equal((await sendNotice(db,"admin",input)).duplicate,true);
  assert.equal((await claimNotice(db,other,input.id)).notice,null);
  assert.equal((await playerControls(db,userId)).pending,input.id);
  const claims=await Promise.all([claimNotice(db,userId,input.id),claimNotice(db,userId,input.id)]);
  assert.equal(claims.filter(c=>c.notice).length,1);
  assert.equal((await playerControls(db,userId)).pending,null);
  const broadcast={...input,id:randomUUID(),target:"all",destination:""};
  await sendNotice(db,"admin",broadcast);
  for(const player of [userId,other])assert.equal((await claimNotice(db,player,broadcast.id)).notice.message,input.message);
  await assert.rejects(setActionLock(db,"admin",userId,{action:"stake",locked:true,reason:" "}));
  for(const action of ["stake","withdraw","deposit"]){
    await setActionLock(db,"admin",userId,{action,locked:true,reason:"Check "+action});
    assert.equal(await blockedReason(db,userId,action),"Check "+action);
    assert.equal(await blockedReason(db,other,action),undefined);
  }
  await assert.rejects(assertStakeAllowed(db,"football",2,userId),/Check stake/);
  await assert.rejects(assertStakeAllowed(db,"volta-mines",2,userId),/Check stake/);
  await setActionLock(db,"admin",userId,{action:"stake",locked:false});
  assert.deepEqual((await playerControls(db,userId)).locks,{withdraw:"Check withdraw",deposit:"Check deposit"});
  assert.equal((await db.query("SELECT * FROM admin_actions WHERE action LIKE 'player.%'")).rows.length,6);
});
