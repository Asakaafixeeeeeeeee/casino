import test from "node:test";
import assert from "node:assert/strict";
import { setupWalletDb } from "./helpers/walletDb.js";
import { deposit, postMovement, SystemAccount } from "../src/services/balanceService.js";
import { betEligibility } from "../src/services/moneyRules.js";
import { withdrawalView } from "../src/services/withdrawals.js";
import { setUserWithdrawalPrivileges } from "../src/services/admin.js";

test("Kings Mode can stake deposits, mixed funds and winnings without exceeding the balance", async () => {
  const { db, client, userId, balance } = await setupWalletDb();
  const house = { userId: null, systemAccount: SystemAccount.House, currencyCode: "GHS" };
  const player = { userId, currencyCode: "GHS" };
  await client.query("BEGIN");
  await deposit(client, userId, "GHS", 30, "king:deposit");
  await postMovement(client, { entryType: "BET_SETTLED", idempotencyKey: "king:win", legs: [
    { ...house, direction: "DEBIT", amountMajor: 40 },
    { ...player, direction: "CREDIT", amountMajor: 40 }
  ] });
  await client.query("COMMIT");
  assert.equal((await betEligibility(db, userId, 31)).eligible, false);
  await setUserWithdrawalPrivileges(db, "0200000001", userId, { kings_mode: true });
  const view = await withdrawalView(db, userId);
  assert.equal(view.withdrawable, 70);
  assert.equal(view.playthrough.enabled, false);
  assert.equal(view.deposit_requirement.enabled, false);
  async function stake(amountMajor: number) {
    await client.query("BEGIN");
    try {
      await postMovement(client, { entryType: "BET_PLACED", idempotencyKey: "king:stake:" + amountMajor, legs: [
        { ...player, direction: "DEBIT", amountMajor },
        { ...house, direction: "CREDIT", amountMajor }
      ] });
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
  }
  for (const [amount, left] of [[10, 60], [35, 25], [25, 0]] as const) {
    assert.equal((await betEligibility(db, userId, amount)).eligible, true);
    await stake(amount);
    assert.equal(await balance(), left);
  }
  await assert.rejects(stake(1));
  assert.equal(await balance(), 0);
});
