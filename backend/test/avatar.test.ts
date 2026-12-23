import test from "node:test";
import assert from "node:assert/strict";
import {setupWalletDb} from "./helpers/walletDb.js";

test("profile starts with football, persists a selection and rejects out-of-range values",async()=>{
  const {db,userId}=await setupWalletDb();
  const read=async()=>(await db.query("SELECT avatar_index FROM users WHERE id=$1",[userId])).rows[0].avatar_index;
  assert.equal(await read(),20);
  await db.query("UPDATE users SET avatar_index=0 WHERE id=$1",[userId]);
  assert.equal(await read(),0);
  await assert.rejects(db.query("UPDATE users SET avatar_index=24 WHERE id=$1",[userId]));
  assert.equal(await read(),0);
});
