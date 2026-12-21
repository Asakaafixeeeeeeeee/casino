import test from "node:test";
import assert from "node:assert/strict";
import { setupWalletDb } from "./helpers/walletDb.js";
import { setUserWithdrawalPrivileges, userDetail } from "../src/services/admin.js";
import { deposit } from "../src/services/balanceService.js";
import { requestWithdrawal, saveWithdrawalMode, withdrawalSettingsView, withdrawalView } from "../src/services/withdrawals.js";

test("Instant is the Kings default, with independent mode choices and a mandatory recipient match", async t => {
  const { db, userId, client, balance } = await setupWalletDb();
  const user = { id: userId, phone: "0241234567" };
  const change = (kings_mode: boolean) => setUserWithdrawalPrivileges(db, "0200000001", userId, { kings_mode });
  await db.query("UPDATE users SET full_name='Test Owner', phone=$2 WHERE id=$1", [userId, user.phone]);
  await client.query("BEGIN");
  await deposit(client, userId, "GHS", 100, "test:fund");
  await client.query("COMMIT");
  assert.equal((await withdrawalView(db, userId)).withdraw_mode, "manual");
  assert.equal((await change(true)).withdraw_mode, "instant");
  assert.equal((await withdrawalSettingsView(db, userId)).withdraw_mode, "instant");
  assert.equal((await withdrawalView(db, userId)).withdraw_mode, "instant");
  assert.equal((await userDetail(db, userId)).profile.withdraw_mode, "instant");

  const original = process.env;
  process.env = { ...original, MOOLRE_USER:"test", MOOLRE_ACCOUNT:"test", MOOLRE_KEY:"test", MOOLRE_PAYOUTS_ENABLED:"true" };
  t.after(() => { process.env = original; });
  let transfers = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (!url.endsWith("/validate")) transfers++;
    return Response.json({ status: 1, data: "Different Owner" });
  });
  await assert.rejects(requestWithdrawal(db, user, 20, "mismatch", false, true), /does not match/);
  assert.equal(transfers, 0);
  assert.equal(await balance(), 100);
  assert.equal((await db.query("SELECT id FROM withdrawals WHERE user_id=$1", [userId])).rows.length, 0);

  await saveWithdrawalMode(db, userId, "manual");
  assert.equal((await withdrawalView(db, userId)).withdraw_mode, "manual");
  await saveWithdrawalMode(db, userId, "instant");
  assert.equal((await change(false)).withdraw_mode, "manual");
  assert.equal((await withdrawalView(db, userId)).withdraw_mode, "manual");
  assert.equal((await change(true)).withdraw_mode, "instant");
});
