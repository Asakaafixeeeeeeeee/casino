import assert from "node:assert/strict";
import test from "node:test";
import { setupWalletDb } from "./helpers/walletDb.js";
import { settleIntent } from "../src/services/tellerSettlement.js";
import { activeDepositRestriction } from "../src/services/depositRestrictions.js";

test("extended allowance restricts on failure 51 and ignores duplicate settlements", async () => {
  const { db, userId, intentWithTx } = await setupWalletDb();
  await db.query("UPDATE users SET phone = '0556185004' WHERE id = $1", [userId]);
  for (let i = 1; i <= 51; i++) {
    const tx = "retry-" + i;
    await intentWithTx(150, tx);
    await settleIntent(db, tx, "declined", null);
    if (i === 1) await settleIntent(db, tx, "declined", null);
    assert.equal(Boolean(await activeDepositRestriction(db, userId)), i === 51);
  }
  assert.equal((await db.query("SELECT deposit_failure_count FROM users WHERE id = $1", [userId])).rows[0].deposit_failure_count, 0);
});
